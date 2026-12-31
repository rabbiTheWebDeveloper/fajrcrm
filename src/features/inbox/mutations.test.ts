import { randomUUID } from "node:crypto"

import { Types } from "mongoose"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { inboxViews, type InboxView } from "@/config/crm"
import { seal } from "@/lib/secret-box"
import { CrmActivityModel } from "@/model/crm-activity-model"
import { UserModel } from "@/model/user-model"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { WaMessageModel } from "@/model/wa-message-model"
import { WaSyncModel } from "@/model/wa-sync-model"
import { EvolutionClient, EvolutionError } from "@/service/whatsapp/evolution"
import { ingestMessages } from "@/service/whatsapp/ingest"
import { setupTestDatabase } from "@/test/database"

import { getChatEvents, getConversations, getMessages, getSummary } from "./queries"
import { addNote, markRead, retryMessage, lookUpPerson, sendMessage, startConversation, updateConversation } from "./mutations"

vi.mock("next/server", () => ({ after: (task: () => unknown) => void task() }))
vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock("next/navigation", () => ({ redirect: vi.fn() }))

setupTestDatabase()

const PHONE = "8801700000001@s.whatsapp.net"
const nadia = { id: String(new Types.ObjectId()), name: "Nadia", email: "n@example.com", role: "agent" as const, inboxes: [...inboxViews] }
const rabbi = { id: String(new Types.ObjectId()), name: "Rabbi", email: "r@example.com", role: "admin" as const, inboxes: [...inboxViews] }
const T0 = Math.floor(Date.now() / 1000) - 600

let chatId: string
let sendText: ReturnType<typeof vi.spyOn>
let receipts: ReturnType<typeof vi.spyOn>

beforeEach(async () => {
  vi.restoreAllMocks()
  sendText = vi.spyOn(EvolutionClient.prototype, "sendText").mockImplementation(async () => ({ key: { id: randomUUID(), fromMe: true, remoteJid: PHONE } }))
  receipts = vi.spyOn(EvolutionClient.prototype, "markRead").mockResolvedValue()
  vi.stubEnv("EVOLUTION_WEBHOOK_SECRET", "test-secret")
  await WaSyncModel.create({ _id: "sales", label: "Sales", token: seal("sales-token") })
  await ingestMessages(
    ["a", "b", "c"].map((id, index) => ({
      key: { id, fromMe: false, remoteJid: PHONE },
      pushName: "Karim",
      message: { conversation: id },
      messageTimestamp: T0 + index,
    })),
    { instance: "sales", live: true }
  )
  chatId = String((await WaConversationModel.findOne().lean())?._id)
})

const inbound = () => WaMessageModel.find({ direction: "in" }).sort({ sentAt: 1 }).lean()
const outgoing = (text: string, clientId: string = randomUUID()) => ({ clientId, text })

describe("who read what", () => {
  it("records each teammate once, with one log entry per visit", async () => {
    const newest = (await inbound()).at(-1)
    expect(await markRead(nadia, chatId, [String(newest?._id)])).toBe(3)
    expect(await markRead(nadia, chatId, [String(newest?._id)])).toBe(0)
    expect(await markRead(rabbi, chatId, [String(newest?._id)])).toBe(1)

    expect((await inbound()).map((message) => message.readBy.map((mark) => mark.name))).toEqual([["Nadia"], ["Nadia"], ["Nadia", "Rabbi"]])
    expect(await WaConversationModel.findOne().lean()).toMatchObject({ unreadCount: 0, lastReadBy: { name: "Nadia" } })
    expect(await CrmActivityModel.find({ type: "messages.read" }).sort({ at: 1 }).lean()).toMatchObject([
      { userName: "Nadia", count: 3, conversationName: "Karim" },
      { userName: "Rabbi", count: 1 },
    ])
  })

  it("does not double count when two tabs report the same read at once", async () => {
    const ids = (await inbound()).map((message) => String(message._id))
    await Promise.all([markRead(nadia, chatId, ids), markRead(nadia, chatId, ids)])
    for (const message of await inbound()) expect(message.readBy).toHaveLength(1)
  })

  it("sends read receipts for new messages only", async () => {
    const ids = (await inbound()).map((message) => String(message._id))
    await markRead(nadia, chatId, ids)
    await vi.waitFor(() => expect(receipts).toHaveBeenCalledTimes(1))
    await markRead(rabbi, chatId, ids)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(receipts).toHaveBeenCalledTimes(1)
  })

  it("records the read even when the number's token can't be read", async () => {
    await WaSyncModel.updateOne({ _id: "sales" }, { $set: { token: "damaged" } })
    const ids = (await inbound()).map((message) => String(message._id))
    expect(await markRead(nadia, chatId, ids)).toBe(ids.length)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(receipts).not.toHaveBeenCalled()
  })

  it("ignores message ids from another chat", async () => {
    expect(await markRead(nadia, String(new Types.ObjectId()), []).catch((error) => error.status)).toBe(404)
    expect(await markRead(nadia, chatId, [String(new Types.ObjectId())])).toBe(0)
  })
})

describe("who sent what", () => {
  it("stores the sender and shows it on the chat", async () => {
    const sent = await sendMessage(nadia, chatId, outgoing("  Walaikum assalam  "))
    expect(sent).toMatchObject({ status: "sent", body: "Walaikum assalam", sentBy: { name: "Nadia" } })
    expect((await WaConversationModel.findOne().lean())?.lastMessage).toMatchObject({ direction: "out", sentByName: "Nadia" })
    expect(await CrmActivityModel.findOne({ type: "message.sent" }).lean()).toMatchObject({ userName: "Nadia", conversationName: "Karim" })
  })

  it("sends once when the browser repeats the request", async () => {
    const message = outgoing("Hello")
    await Promise.all([sendMessage(nadia, chatId, message), sendMessage(nadia, chatId, message)])
    expect(sendText).toHaveBeenCalledTimes(1)
    expect(await WaMessageModel.countDocuments({ direction: "out" })).toBe(1)
  })

  it("keeps the sender when WhatsApp's own report was stored first", async () => {
    sendText.mockImplementation(async () => {
      await WaMessageModel.create({ instance: "sales", conversation: chatId, keyId: "K1", direction: "out", type: "text", body: "Hi!", status: "delivered", sentAt: new Date() })
      return { key: { id: "K1", fromMe: true, remoteJid: PHONE } }
    })
    await sendMessage(nadia, chatId, outgoing("Hi!"))
    expect(await WaMessageModel.find({ direction: "out" }).lean()).toMatchObject([{ keyId: "K1", status: "delivered", sentBy: { name: "Nadia" } }])
  })

  it("keeps a failed message with the reason, and can send it again", async () => {
    sendText.mockRejectedValueOnce(new EvolutionError("WhatsApp is disconnected. A super admin can reconnect it.", "rejected"))
    const failed = await sendMessage(nadia, chatId, outgoing("Price is 2000"))
    expect(failed).toMatchObject({ status: "failed", error: "WhatsApp is disconnected. A super admin can reconnect it." })
    expect((await WaConversationModel.findOne().lean())?.lastMessage?.body).toBe("c")

    expect(await retryMessage(rabbi, failed.id)).toMatchObject({ status: "sent", error: null, sentBy: { name: "Rabbi" } })
    await expect(retryMessage(rabbi, failed.id)).rejects.toThrow("can't be sent again")
  })

  it("refuses empty and oversized messages", async () => {
    await expect(sendMessage(nadia, chatId, outgoing("   "))).rejects.toThrow("Write a message")
    await expect(sendMessage(nadia, chatId, outgoing("x".repeat(5000)))).rejects.toThrow("4096")
    expect(sendText).not.toHaveBeenCalled()
  })
})

describe("chat details", () => {
  it("logs changes, and nothing when nothing changed", async () => {
    await updateConversation(nadia, chatId, { stage: "qualified", status: "closed" })
    await updateConversation(nadia, chatId, { stage: "qualified", status: "closed" })
    expect((await CrmActivityModel.find().sort({ _id: 1 }).lean()).map((entry) => entry.type)).toEqual(["contact.updated", "conversation.closed"])
  })

  it("finds the existing chat for a number typed the local way", async () => {
    const check = vi.spyOn(EvolutionClient.prototype, "checkNumber")
    expect((await startConversation(nadia, { phone: "01700-000001" })).id).toBe(chatId)
    expect(check).not.toHaveBeenCalled()
  })

  it("explains when a number is not on WhatsApp", async () => {
    vi.spyOn(EvolutionClient.prototype, "checkNumber").mockResolvedValue({ exists: false, jid: "" })
    await expect(startConversation(nadia, { phone: "01799999999" })).rejects.toThrow("not on WhatsApp")
  })

  it("shows who a new number belongs to, without storing anything", async () => {
    vi.spyOn(EvolutionClient.prototype, "checkNumber").mockResolvedValue({ exists: true, jid: "8801799999999@s.whatsapp.net", name: "Selina" })
    vi.spyOn(EvolutionClient.prototype, "getPhotoUrl").mockResolvedValue("https://pps.whatsapp.net/v/new.jpg")
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("jpg", { headers: { "content-type": "image/jpeg" } }))
    expect(await lookUpPerson(nadia, { phone: "01799999999" })).toEqual({
      phone: "8801799999999",
      name: "Selina",
      photo: `data:image/jpeg;base64,${Buffer.from("jpg").toString("base64")}`,
      chatId: null,
    })
    expect(await WaConversationModel.countDocuments()).toBe(1)
  })

  it("points to the chat we already have, and stops someone checking number after number", async () => {
    expect(await lookUpPerson(nadia, { phone: "01700-000001" })).toMatchObject({ name: "Karim", chatId })
    for (let i = 0; i < 59; i++) await lookUpPerson(nadia, { phone: "01700-000001" })
    await expect(lookUpPerson(nadia, { phone: "01700-000001" })).rejects.toMatchObject({ status: 429 })
    expect(await lookUpPerson(rabbi, { phone: "01700-000001" })).toMatchObject({ chatId })
  })
})

describe("several numbers of ours", () => {
  const addSupport = () => WaSyncModel.create({ _id: "support", label: "Support", token: seal("support-token") })

  it("sends from the number the chat is on", async () => {
    await addSupport()
    await sendMessage(nadia, chatId, outgoing("Hello"))
    expect((sendText.mock.contexts[0] as EvolutionClient).instance).toBe("sales")
  })

  it("asks which number to use, and opens a separate chat on each", async () => {
    await addSupport()
    vi.spyOn(EvolutionClient.prototype, "checkNumber").mockResolvedValue({ exists: true, jid: PHONE })
    await expect(startConversation(nadia, { phone: "01700-000001" })).rejects.toThrow("Pick the number")
    await expect(startConversation(nadia, { phone: "01700-000001", numberId: "gone" })).rejects.toThrow("Pick the number")
    expect((await startConversation(nadia, { phone: "01700-000001", numberId: "sales" })).id).toBe(chatId)
    expect(await startConversation(nadia, { phone: "01700-000001", numberId: "support" })).toMatchObject({ numberId: "support" })
    expect(await WaConversationModel.countDocuments()).toBe(2)
  })

  it("keeps the message and says why when the number was removed", async () => {
    await WaSyncModel.updateOne({ _id: "sales" }, { $set: { removedAt: new Date() } })
    expect(await sendMessage(nadia, chatId, outgoing("Hello"))).toMatchObject({
      status: "failed",
      error: "This WhatsApp number is no longer in the CRM.",
    })
    expect(sendText).not.toHaveBeenCalled()
  })
})

describe("inboxes", () => {
  const list = async (view: Parameters<typeof getConversations>[1]["view"], search = "") =>
    (await getConversations(nadia, { view, filter: "all", search, number: null, cursor: null })).items.map((item) => item.id)

  it("moves a chat, logs it once, and counts unread per inbox", async () => {
    expect(await list("unsorted")).toEqual([chatId])
    expect(await getSummary(nadia)).toMatchObject({ unreadChats: 1, unreadByInbox: { unsorted: 1, "after-sales": 0 } })

    expect(await updateConversation(nadia, chatId, { category: "after-sales" })).toMatchObject({ category: "after-sales" })
    await updateConversation(nadia, chatId, { category: "after-sales" })
    expect(await CrmActivityModel.find({ type: "conversation.moved" }).lean()).toMatchObject([{ userName: "Nadia", detail: "After sales" }])

    expect([await list("after-sales"), await list(null), await list("unsorted"), await list("new-sales")]).toEqual([[chatId], [chatId], [], []])
    expect(await list("new-sales", "Karim")).toEqual([chatId])
    expect(await getSummary(nadia)).toMatchObject({ unreadChats: 1, unreadByInbox: { unsorted: 0, "after-sales": 1 } })
    await expect(updateConversation(nadia, chatId, { category: "other" })).rejects.toThrow()
  })

  it("treats chats from before there were inboxes as not sorted", async () => {
    await WaConversationModel.collection.updateMany({}, { $unset: { category: "" } })
    expect(await list("unsorted")).toEqual([chatId])
    expect((await getSummary(nadia)).unreadByInbox.unsorted).toBe(1)
  })

  it("starts new chats in the inbox of their number, and leaves existing ones alone", async () => {
    await WaSyncModel.updateOne({ _id: "sales" }, { $set: { category: "new-sales" } })
    const write = (id: string, phone: string) =>
      ingestMessages([{ key: { id, fromMe: false, remoteJid: `${phone}@s.whatsapp.net` }, message: { conversation: id }, messageTimestamp: T0 + 9 }], {
        instance: "sales",
        live: true,
      })
    await write("d", "8801700000001")
    await write("e", "8801700000002")
    expect((await WaConversationModel.find().sort({ phone: 1 }).lean()).map((chat) => chat.category)).toEqual([null, "new-sales"])

    vi.spyOn(EvolutionClient.prototype, "checkNumber").mockImplementation(async (digits) => ({ exists: true, jid: `${digits}@s.whatsapp.net` }))
    expect((await startConversation(nadia, { phone: "01700000003", category: "teacher-development" })).category).toBe("teacher-development")
    expect((await startConversation(nadia, { phone: "01700000004" })).category).toBe("new-sales")
    expect((await startConversation(nadia, { phone: "01700000002", category: "after-sales" })).category).toBe("new-sales")
  })
})

describe("inbox access", () => {
  const agent = (...inboxes: InboxView[]) => ({ ...nadia, inboxes })
  const search = async (user: typeof nadia, text = "") =>
    (await getConversations(user, { view: null, filter: "all", search: text, number: null, cursor: null })).items.length

  it("hides chats of other inboxes everywhere", async () => {
    await updateConversation(rabbi, chatId, { category: "after-sales" })
    const outsider = agent("new-sales", "unsorted")
    expect([await search(outsider), await search(outsider, "Karim"), await search(agent("after-sales"), "Karim")]).toEqual([0, 0, 1])
    expect(await getSummary(outsider)).toMatchObject({ unreadChats: 0, unreadByInbox: { "after-sales": 0 } })
    expect(await getConversations(outsider, { view: "after-sales", filter: "all", search: "", number: null, cursor: null })).toMatchObject({ items: [] })

    const [message] = await inbound()
    sendText.mockRejectedValueOnce(new EvolutionError("Down", "rejected"))
    const failed = await sendMessage(rabbi, chatId, outgoing("Hi"))
    const calls = [
      () => getMessages(outsider, chatId, null),
      () => getChatEvents(outsider, chatId),
      () => markRead(outsider, chatId, [String(message._id)]),
      () => sendMessage(outsider, chatId, outgoing("Hello")),
      () => addNote(outsider, chatId, outgoing("Note")),
      () => retryMessage(outsider, failed.id),
      () => updateConversation(outsider, chatId, { category: "new-sales" }),
      () => startConversation(outsider, { phone: "01700-000001" }),
      () => lookUpPerson(outsider, { phone: "01700-000001" }),
    ]
    for (const call of calls) await expect(call()).rejects.toMatchObject({ status: 403 })
    expect(sendText).toHaveBeenCalledTimes(1)
    expect(await WaMessageModel.findById(failed.id).lean()).toMatchObject({ status: "failed", sentBy: { name: "Rabbi" } })
  })

  it("treats chats without the field as not sorted", async () => {
    await WaConversationModel.collection.updateMany({}, { $unset: { category: "" } })
    expect([await search(agent("unsorted")), await search(agent("new-sales"))]).toEqual([1, 0])
    expect((await getSummary(agent("unsorted"))).unreadChats).toBe(1)
  })

  it("assigns only to people who can open the chat, and frees it when it moves away from them", async () => {
    const make = (name: string, inboxes: string[]) => UserModel.create({ fullName: name, email: `${name}@example.com`, password: "x", role: "agent", inboxes })
    const [seller, support] = [await make("Seller", ["new-sales"]), await make("Support", ["after-sales"])]
    await updateConversation(rabbi, chatId, { category: "new-sales" })
    await expect(updateConversation(rabbi, chatId, { assignedTo: String(support._id) })).rejects.toThrow("Support can't open New sales")
    await updateConversation(rabbi, chatId, { assignedTo: String(seller._id) })
    // Handing a chat over to another team is allowed, also when it then leaves the own inbox.
    expect(await updateConversation(agent("new-sales"), chatId, { category: "after-sales" })).toMatchObject({ category: "after-sales", assignedTo: null })
  })

  it("starts new chats where their author can open them", async () => {
    await WaSyncModel.updateOne({ _id: "sales" }, { $set: { category: "new-sales" } })
    vi.spyOn(EvolutionClient.prototype, "checkNumber").mockImplementation(async (digits) => ({ exists: true, jid: `${digits}@s.whatsapp.net` }))
    expect((await startConversation(agent("after-sales"), { phone: "01700000005" })).category).toBe("after-sales")
    await expect(startConversation(agent("after-sales"), { phone: "01700000006", category: "new-sales" })).rejects.toMatchObject({ status: 403 })
  })
})
