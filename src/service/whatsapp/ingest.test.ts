import { Types } from "mongoose"
import { describe, expect, it } from "vitest"

import { CrmActivityModel } from "@/model/crm-activity-model"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { WaMessageModel } from "@/model/wa-message-model"
import { setupTestDatabase } from "@/test/database"

import { applyDelete, applyReadElsewhere, applyStatus, ingestMessages } from "./ingest"
import type { RawMessage } from "./parse"

setupTestDatabase()

const PHONE = "8801700000001@s.whatsapp.net"
const LID = "111222333444@lid"
const T0 = Math.floor(Date.now() / 1000) - 3600

const raw = (id: string, over: { jid?: string; alt?: string; fromMe?: boolean; text?: string; at?: number; name?: string } = {}): RawMessage => ({
  key: { id, fromMe: over.fromMe ?? false, remoteJid: over.jid ?? PHONE, remoteJidAlt: over.alt },
  pushName: over.name ?? "Karim",
  message: { conversation: over.text ?? `message ${id}` },
  messageTimestamp: T0 + (over.at ?? 0),
})
const CRM = "CRM"
const live = (messages: RawMessage[], instance = CRM) => ingestMessages(messages, { instance, live: true })
const chat = () => WaConversationModel.findOne().lean()

describe("receiving messages", () => {
  it("creates the chat, counts unread and shows the last message", async () => {
    await live([raw("1"), raw("2", { at: 5, text: "Are you there?" })])
    expect(await chat()).toMatchObject({
      phone: "8801700000001",
      pushName: "Karim",
      unreadCount: 2,
      lastMessage: { body: "Are you there?", direction: "in" },
    })
  })

  it("stores a message once, however often and however simultaneously it arrives", async () => {
    await Promise.all([live([raw("1")]), live([raw("1")]), live([raw("1")]), live([raw("2", { at: 1 })])])
    await live([raw("1"), raw("2", { at: 1 })])
    expect(await WaConversationModel.countDocuments()).toBe(1)
    expect(await WaMessageModel.countDocuments()).toBe(2)
    expect((await chat())?.unreadCount).toBe(2)
  })

  it("keeps the newest message on the chat when an older one arrives late", async () => {
    await live([raw("new", { at: 100, text: "newest" })])
    await live([raw("old", { at: 1, text: "late" })])
    expect((await chat())?.lastMessage?.body).toBe("newest")
  })

  it("does not mark history as unread or reopen closed chats", async () => {
    await ingestMessages([raw("1")], { instance: CRM, live: false })
    await WaConversationModel.updateOne({}, { $set: { status: "closed" } })
    await ingestMessages([raw("2", { at: 1 })], { instance: CRM, live: false })
    expect(await chat()).toMatchObject({ unreadCount: 0, status: "closed" })
    await live([raw("3", { at: 2 })])
    expect(await chat()).toMatchObject({ unreadCount: 1, status: "open" })
  })

  it("clears unread when someone answers from the phone, but not for messages after the answer", async () => {
    await live([raw("1"), raw("2", { at: 5 })])
    await live([raw("reply", { at: 10, fromMe: true }), raw("3", { at: 20 })])
    expect((await chat())?.unreadCount).toBe(1)
  })

  it("clears unread when it is read on the phone", async () => {
    await live([raw("1"), raw("2", { at: 5 }), raw("3", { at: 10 })])
    await applyReadElsewhere(CRM, "2")
    expect((await chat())?.unreadCount).toBe(1)
  })
})

describe("one person, two WhatsApp addresses", () => {
  it("joins both chats and keeps messages, team data and history", async () => {
    await live([raw("old", { jid: LID, name: "" })])
    await live([raw("new", { jid: PHONE, at: 50 })])
    expect(await WaConversationModel.countDocuments()).toBe(2)
    await WaConversationModel.updateOne({ jids: LID }, { $set: { name: "Karim sir", stage: "qualified" } })
    const user = new Types.ObjectId()
    const phoneChat = await WaConversationModel.findOne({ jids: PHONE }).lean()
    await CrmActivityModel.create({ type: "messages.read", user, userName: "Nadia", conversation: phoneChat?._id, at: new Date() })

    await live([raw("link", { jid: LID, alt: PHONE, at: 60 })])

    const chats = await WaConversationModel.find().lean()
    expect(chats).toHaveLength(1)
    expect(chats[0]).toMatchObject({ jid: PHONE, phone: "8801700000001", name: "Karim sir", stage: "qualified", unreadCount: 3 })
    expect(chats[0].jids.sort()).toEqual([LID, PHONE].sort())
    expect(await WaMessageModel.countDocuments({ conversation: chats[0]._id })).toBe(3)
    expect(await CrmActivityModel.countDocuments({ conversation: chats[0]._id })).toBe(1)
  })

  it("uses the known chat for either address afterwards", async () => {
    await live([raw("1", { jid: LID, alt: PHONE })])
    await live([raw("2", { jid: PHONE, at: 1 }), raw("3", { jid: LID, at: 2 })])
    expect(await WaConversationModel.countDocuments()).toBe(1)
    expect(await WaMessageModel.countDocuments()).toBe(3)
  })
})

describe("several numbers of ours", () => {
  it("keeps the same customer apart per number", async () => {
    await live([raw("1", { text: "to sales" })], "sales")
    await live([raw("2", { text: "to support" })], "support")
    const chats = await WaConversationModel.find().sort({ instance: 1 }).lean()
    expect(chats).toMatchObject([
      { instance: "sales", jid: PHONE, unreadCount: 1, lastMessage: { body: "to sales" } },
      { instance: "support", jid: PHONE, unreadCount: 1, lastMessage: { body: "to support" } },
    ])
  })

  it("stores both sides when our own numbers write to each other with one message id", async () => {
    await live([raw("same", { jid: "8801800000002@s.whatsapp.net", fromMe: true })], "sales")
    await live([raw("same", { jid: "8801800000001@s.whatsapp.net" })], "support")
    expect(await WaMessageModel.countDocuments({ keyId: "same" })).toBe(2)
    await applyStatus("sales", "same", "read")
    await applyDelete("support", "same")
    expect(await WaMessageModel.findOne({ instance: "sales" }).lean()).toMatchObject({ status: "read", deletedAt: null })
  })
})

describe("messages sent from the CRM", () => {
  it("recognises its own message when WhatsApp reports it first, and keeps the sender", async () => {
    await live([raw("1")])
    const conversation = await chat()
    const user = new Types.ObjectId()
    await WaMessageModel.create({
      instance: CRM,
      conversation: conversation?._id,
      clientId: "c1",
      direction: "out",
      type: "text",
      body: "On my way",
      status: "pending",
      sentBy: { user, name: "Nadia" },
      sentAt: new Date((T0 + 10) * 1000),
    })
    await live([raw("mine", { fromMe: true, text: "On my way", at: 10 })])
    const own = await WaMessageModel.find({ direction: "out" }).lean()
    expect(own).toHaveLength(1)
    expect(own[0]).toMatchObject({ keyId: "mine", status: "sent", sentBy: { name: "Nadia" } })
  })

  it("only moves delivery status forward", async () => {
    await live([raw("mine", { fromMe: true })])
    await applyStatus(CRM, "mine", "read")
    await applyStatus(CRM, "mine", "delivered")
    expect((await WaMessageModel.findOne().lean())?.status).toBe("read")
    expect((await chat())?.lastMessage?.status).toBe("read")
  })
})

describe("deleting", () => {
  it("removes the text everywhere and the unread mark", async () => {
    await live([raw("1", { text: "secret" })])
    await applyDelete(CRM, "1")
    const message = await WaMessageModel.findOne().lean()
    expect(message?.body).toBe("")
    expect(message?.deletedAt).toBeTruthy()
    expect(await chat()).toMatchObject({ unreadCount: 0, lastMessage: { body: "Deleted message" } })
  })
})
