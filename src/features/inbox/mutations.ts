import "server-only"

import { after } from "next/server"
import { z } from "zod"

import { inboxCategories, inboxLabels, leadStageLabels, leadStages, type InboxCategory } from "@/config/crm"
import { ApiError } from "@/lib/api"
import { canSeeInbox, resolveInboxes } from "@/lib/inbox-access"
import { normalizePhone } from "@/lib/phone"
import { takeAttempt } from "@/lib/rate-limit"
import { publishChange } from "@/lib/realtime"
import { toUserRole, type CurrentUser } from "@/lib/session"
import { UserModel } from "@/model/user-model"
import { WaConversationModel, type WaConversation } from "@/model/wa-conversation-model"
import { WaMessageModel, type WaMessage } from "@/model/wa-message-model"
import type { WaSync } from "@/model/wa-sync-model"
import { logActivity, logRead } from "@/service/activity"
import { dbConnect } from "@/service/mongo"
import { isDuplicateKey, recountUnread, toLastMessage } from "@/service/whatsapp/conversations"
import { EvolutionError, type EvolutionClient } from "@/service/whatsapp/evolution"
import { clientFor, findNumber, listNumbers } from "@/service/whatsapp/numbers"
import { contactName, isPhoneJid, statusesBefore, type MessageStatus, type RawMessage } from "@/service/whatsapp/parse"
import { downloadPhoto } from "@/service/whatsapp/profiles"

import { findConversation, getTitle, toConversationItem, toMessageItem } from "./queries"
import { MAX_FILE_BYTES, MAX_TEXT_LENGTH, type ConversationItem, type MessageItem, type MessageType, type PersonPreview } from "./types"

const reference = (conversation: WaConversation) => ({ id: String(conversation._id), name: getTitle(conversation) })

/** Records that this teammate has seen these messages, and tells the customer if that is switched on. */
export async function markRead(user: CurrentUser, conversationId: string, messageIds: string[]): Promise<number> {
  const conversation = await findConversation(user, conversationId)
  const newest = await WaMessageModel.findOne({ _id: { $in: messageIds }, conversation: conversationId, direction: "in" })
    .sort({ sentAt: -1 })
    .select("sentAt")
    .lean()
  if (!newest) return 0

  // Opening a chat reads everything new in it, as in WhatsApp, also what is further up than the screen shows.
  const targets = await WaMessageModel.find({
    conversation: conversationId,
    direction: "in",
    "readBy.user": { $ne: user.id },
    $or: [{ _id: { $in: messageIds } }, { unread: true, sentAt: { $lte: newest.sentAt } }],
  })
    .select("keyId remoteJid unread")
    .lean()
  if (targets.length === 0) return 0

  const at = new Date()
  const result = await WaMessageModel.updateMany(
    { _id: { $in: targets.map((target) => target._id) }, "readBy.user": { $ne: user.id } },
    { $push: { readBy: { user: user.id, name: user.name, at } }, $set: { unread: false } }
  )
  if (result.modifiedCount === 0) return 0

  const wasUnread = targets.filter((target) => target.unread)
  if (wasUnread.length > 0) {
    await recountUnread([conversation._id])
    await WaConversationModel.updateOne(
      { _id: conversationId },
      { $set: { lastReadBy: { user: user.id, name: user.name, at } } }
    )
  }
  await logRead(user, reference(conversation), result.modifiedCount)

  after(async () => {
    await publishChange({ conversationIds: [conversationId] })
    if (wasUnread.length === 0 || !(await findNumber(conversation.instance))?.sendReadReceipts) return
    // WhatsApp accepts receipts for phone addresses only.
    const receipts = wasUnread.flatMap((target) => {
      const jid = [target.remoteJid, conversation.jid].find((item) => item && isPhoneJid(item))
      return jid && target.keyId ? [{ remoteJid: jid, id: target.keyId }] : []
    })
    if (receipts.length === 0) return
    // Blue ticks are a courtesy: the read is already recorded, so a removed number must not raise an error here.
    await clientFor(conversation.instance)
      .then((client) => client.markRead(receipts))
      .catch(() => {})
  })
  return result.modifiedCount
}

const changesSchema = z
  .object({
    name: z.string().trim().max(120, "Use at most 120 characters for the name."),
    email: z.union([z.literal(""), z.email("Enter an email like name@example.com.")]),
    stage: z.enum(leadStages).nullable(),
    category: z.enum(inboxCategories).nullable(),
    status: z.enum(["open", "closed"]),
    assignedTo: z.string().regex(/^[a-f\d]{24}$/i).nullable(),
  })
  .partial()

export async function updateConversation(user: CurrentUser, id: string, input: unknown): Promise<ConversationItem> {
  const changes = changesSchema.parse(input)
  const conversation = await findConversation(user, id)
  const set: Record<string, unknown> = {}
  const logs: Omit<Parameters<typeof logActivity>[0], "user">[] = []

  if (changes.name !== undefined && changes.name !== conversation.name) {
    set.name = changes.name
    logs.push({ type: "contact.updated", detail: "the name" })
  }
  if (changes.email !== undefined && changes.email.toLowerCase() !== conversation.email) {
    set.email = changes.email
    logs.push({ type: "contact.updated", detail: "the email" })
  }
  if (changes.stage !== undefined && changes.stage !== (conversation.stage ?? null)) {
    set.stage = changes.stage
    logs.push({
      type: "contact.updated",
      detail: changes.stage ? `the lead stage to ${leadStageLabels[changes.stage]}` : "the lead stage to none",
    })
  }
  if (changes.category !== undefined && changes.category !== (conversation.category ?? null)) {
    set.category = changes.category
    logs.push({ type: "conversation.moved", detail: inboxLabels[changes.category ?? "unsorted"] })
  }
  if (changes.status !== undefined && changes.status !== conversation.status) {
    set.status = changes.status
    logs.push({ type: changes.status === "closed" ? "conversation.closed" : "conversation.reopened" })
  }
  const category = changes.category !== undefined ? changes.category : (conversation.category ?? null)
  const assignedNow = conversation.assignedTo ? String(conversation.assignedTo.user) : null
  if (changes.assignedTo !== undefined && changes.assignedTo !== assignedNow) {
    if (changes.assignedTo) {
      const teammate = await UserModel.findOne({ _id: changes.assignedTo, isActive: true }).select("fullName role inboxes").lean()
      if (!teammate) throw new ApiError(400, "This teammate is no longer active. Pick someone else.")
      if (!canSeeInbox({ inboxes: resolveInboxes(toUserRole(teammate.role), teammate.inboxes) }, category)) {
        throw new ApiError(400, `${teammate.fullName} can't open ${inboxLabels[category ?? "unsorted"]}. Pick someone else.`)
      }
      set.assignedTo = { user: teammate._id, name: teammate.fullName }
      logs.push({ type: "conversation.assigned", detail: teammate.fullName })
    } else {
      set.assignedTo = null
      logs.push({ type: "conversation.assigned" })
    }
  } else if (set.category !== undefined && assignedNow) {
    // Handed over to a team the assignee is not in: free it, so that team sees it needs someone.
    const assignee = await UserModel.findById(assignedNow).select("role inboxes").lean()
    if (assignee && !canSeeInbox({ inboxes: resolveInboxes(toUserRole(assignee.role), assignee.inboxes) }, category)) {
      set.assignedTo = null
      logs.push({ type: "conversation.assigned" })
    }
  }

  if (logs.length === 0) return toConversationItem(conversation)

  const updated = await WaConversationModel.findByIdAndUpdate(id, { $set: set }, { returnDocument: "after" }).lean<WaConversation>()
  if (!updated) throw new ApiError(404, "This conversation does not exist.")
  for (const entry of logs) await logActivity({ ...entry, user, conversation: reference(updated) })
  after(() => publishChange({ conversationIds: [id] }))
  return toConversationItem(updated)
}

const newChatSchema = z.object({
  phone: z.string("Enter a phone number.").trim().min(1, "Enter a phone number."),
  name: z.string().trim().max(120, "Use at most 120 characters for the name.").optional(),
  /** Which of our numbers to write from. */
  numberId: z.string().max(100).optional(),
  /** Inbox to start it in. A chat that exists already stays where it is. */
  category: z.enum(inboxCategories).optional(),
})

type Target = { number: WaSync; jid: string } & ({ chat: WaConversation } | { chat: null; whatsappName: string })

/** Finds who a typed number belongs to: a chat we already have, or someone new on WhatsApp. */
async function findTarget(user: CurrentUser, { phone, numberId }: { phone: string; numberId?: string }): Promise<Target> {
  const digits = normalizePhone(phone)
  if (!digits) throw new ApiError(400, "Enter a number like 01712345678 or +44 7911 123456.")

  const numbers = await listNumbers()
  const number = numberId ? numbers.find((item) => item._id === numberId) : numbers.length === 1 ? numbers[0] : undefined
  if (!number) throw new ApiError(400, numbers.length > 0 ? "Pick the number to write from." : "Connect a WhatsApp number first.")

  const typed = `${digits}@s.whatsapp.net`
  const existing = await findChat(user, number._id, typed)
  if (existing) return { number, jid: typed, chat: existing }

  const check = await (await clientFor(number._id)).checkNumber(digits)
  if (!check.exists) throw new ApiError(400, "This number is not on WhatsApp.")
  const jid = isPhoneJid(check.jid) ? check.jid : typed
  const known = await findChat(user, number._id, jid)
  return known ? { number, jid, chat: known } : { number, jid, chat: null, whatsappName: contactName(check.name, [jid]) }
}

async function findChat(user: CurrentUser, instance: string, jid: string): Promise<WaConversation | null> {
  const chat = await WaConversationModel.findOne({ instance, jids: jid }).lean<WaConversation>()
  if (!chat || canSeeInbox(user, chat.category)) return chat
  const inbox = inboxLabels[(chat.category as InboxCategory | null) ?? "unsorted"]
  throw new ApiError(403, `This person already has a chat in ${inbox}, which you can't open.`)
}

/** Shows who a number belongs to before anything is written. Nothing is stored. */
export async function lookUpPerson(user: CurrentUser, input: unknown): Promise<PersonPreview> {
  const wanted = newChatSchema.pick({ phone: true, numberId: true }).parse(input)
  // WhatsApp restricts numbers that check many others, and this must not become a way to do that.
  if (!(await takeAttempt(`lookup:${user.id}`, 60, 10 * 60_000))) {
    throw new ApiError(429, "You checked many numbers. Wait a few minutes, or open the chat without checking.")
  }

  const target = await findTarget(user, wanted)
  const phone = target.jid.split("@")[0]
  if (target.chat) {
    const { id, name, whatsappName, photo } = toConversationItem(target.chat)
    return { phone, name: name || whatsappName || null, photo, chatId: id }
  }

  const link = await (await clientFor(target.number._id)).getPhotoUrl(target.jid).catch(() => null)
  const photo = link ? await downloadPhoto(link) : null
  return {
    phone,
    name: target.whatsappName || null,
    photo: photo ? `data:${photo.type};base64,${Buffer.from(photo.bytes).toString("base64")}` : null,
    chatId: null,
  }
}

/** Opens the chat with someone on one of our numbers, creating it if this is the first contact. */
export async function startConversation(user: CurrentUser, input: unknown): Promise<ConversationItem> {
  const { name, category, ...wanted } = newChatSchema.parse(input)
  if (category && !canSeeInbox(user, category)) throw new ApiError(403, `You can't open ${inboxLabels[category]}.`)

  const target = await findTarget(user, wanted)
  if (target.chat) return toConversationItem(target.chat)
  const { number, jid, whatsappName } = target

  // Without a choice the number decides, unless that would put the chat where its own author can't open it.
  const preferred = category ?? (number.category as InboxCategory | null) ?? null
  const start = canSeeInbox(user, preferred) ? preferred : (inboxCategories.find((item) => user.inboxes.includes(item)) ?? null)

  try {
    const created = await WaConversationModel.create({
      instance: number._id,
      jid,
      jids: [jid],
      phone: jid.split("@")[0],
      name: name ?? "",
      pushName: whatsappName,
      category: start,
      lastMessageAt: new Date(),
    })
    after(() => publishChange({ conversationIds: [String(created._id)] }))
    return toConversationItem(created.toObject() as WaConversation)
  } catch (error) {
    const other = isDuplicateKey(error) ? await findChat(user, number._id, jid) : null
    if (other) return toConversationItem(other)
    throw error
  }
}

export type OutgoingMessage = {
  clientId: string
  text: string
  quotedId?: string
  file?: File
  /** Recorded in the browser: sent as a WhatsApp voice message. */
  voice?: { file: File; seconds: number | null }
}

const outgoingSchema = z.object({
  clientId: z.uuid(),
  text: z.string().max(MAX_TEXT_LENGTH, `Messages can have at most ${MAX_TEXT_LENGTH} characters.`),
  quotedId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
})

function toMediaType(mimetype: string): "image" | "video" | "audio" | "document" {
  if (/^image\/(jpeg|png|webp)$/.test(mimetype)) return "image"
  if (/^video\/(mp4|3gpp|quicktime)$/.test(mimetype)) return "video"
  if (/^audio\//.test(mimetype)) return "audio"
  return "document"
}

const kindLabels: Partial<Record<MessageType, string>> = {
  image: "a photo",
  video: "a video",
  audio: "a voice message",
  document: "a file",
}

export async function sendMessage(user: CurrentUser, conversationId: string, input: OutgoingMessage): Promise<MessageItem> {
  const { clientId, text, quotedId } = outgoingSchema.parse({ ...input, text: input.text.trim() })
  const file = input.voice?.file ?? input.file
  if (!text && !file) throw new ApiError(400, "Write a message or add a file.")
  if (file && file.size > MAX_FILE_BYTES) throw new ApiError(400, "This file is larger than 16 MB. Send a smaller one.")
  if (file && file.size === 0) throw new ApiError(400, "This file is empty.")

  const conversation = await findConversation(user, conversationId)
  const quoted = quotedId
    ? await WaMessageModel.findOne({ _id: quotedId, conversation: conversationId }).select("keyId type body").lean()
    : null

  const type = input.voice ? "audio" : file ? toMediaType(file.type) : "text"
  let message: WaMessage
  try {
    const created = await WaMessageModel.create({
      instance: conversation.instance,
      conversation: conversationId,
      clientId,
      direction: "out",
      type,
      body: text,
      media: file
        ? { mimetype: file.type, fileName: file.name, size: file.size, seconds: input.voice?.seconds ?? null }
        : null,
      quoted: quoted?.keyId ? { keyId: quoted.keyId, type: quoted.type, body: quoted.body.slice(0, 300) } : null,
      status: "pending",
      sentBy: { user: user.id, name: user.name },
      sentAt: new Date(),
    })
    message = created.toObject() as WaMessage
  } catch (error) {
    // The browser repeated the request: answer with the first one instead of sending twice.
    const first = isDuplicateKey(error) ? await WaMessageModel.findOne({ clientId }).lean<WaMessage>() : null
    if (first) return toMessageItem(first)
    throw error
  }

  const base64 = file ? Buffer.from(await file.arrayBuffer()).toString("base64") : null
  return deliver(user, conversation, message, (client) => {
    const reply = quoted?.keyId ? { key: { id: quoted.keyId } } : undefined
    if (!file || !base64) return client.sendText(conversation.jid, text, reply)
    if (input.voice) return client.sendVoice(conversation.jid, base64)
    return client.sendMedia(
      conversation.jid,
      {
        mediatype: toMediaType(file.type),
        mimetype: file.type || "application/octet-stream",
        fileName: file.name,
        caption: text || undefined,
        base64,
      },
      reply
    )
  })
}

/** Sends the text of a failed message again, under the name of whoever retries. */
export async function retryMessage(user: CurrentUser, messageId: string): Promise<MessageItem> {
  await dbConnect()
  const target = await WaMessageModel.findById(messageId).select("conversation").lean()
  if (!target) throw new ApiError(404, "This message does not exist.")
  const conversation = await findConversation(user, String(target.conversation))
  const message = await WaMessageModel.findOneAndUpdate(
    { _id: messageId, direction: "out", status: "failed", type: "text", keyId: { $exists: false } },
    { $set: { status: "pending", error: null, sentAt: new Date(), sentBy: { user: user.id, name: user.name } } },
    { returnDocument: "after" }
  ).lean<WaMessage>()
  if (!message) throw new ApiError(409, "This message can't be sent again. Write it once more.")
  return deliver(user, conversation, message, (client) =>
    client.sendText(
      conversation.jid,
      message.body,
      message.quoted?.keyId ? { key: { id: message.quoted.keyId } } : undefined
    )
  )
}

async function deliver(
  user: CurrentUser,
  conversation: WaConversation,
  message: WaMessage,
  send: (client: EvolutionClient) => Promise<RawMessage>
): Promise<MessageItem> {
  const id = String(conversation._id)
  await publishChange({ conversationIds: [id] })

  let failure: string | null = null
  try {
    const sent = await send(await clientFor(conversation.instance))
    if (!sent.key?.id) throw new EvolutionError("WhatsApp did not confirm this message.", "rejected")
    await attachKey(message, sent.key.id)
  } catch (error) {
    failure =
      error instanceof EvolutionError
        ? error.reason === "unreachable"
          ? "No answer from WhatsApp. Check the phone before you send it again."
          : error.message
        : "Something went wrong on our side."
    if (!(error instanceof EvolutionError)) console.error("Send failed", error)
    // Leave it alone if WhatsApp has reported it as sent in the meantime.
    const updated = await WaMessageModel.updateOne(
      { _id: message._id, keyId: { $exists: false } },
      { $set: { status: "failed", error: failure } }
    )
    if (updated.modifiedCount === 0) failure = null
  }

  const final = (await WaMessageModel.findById(message._id).lean<WaMessage>()) ?? message
  if (!failure) {
    await WaConversationModel.updateOne(
      { _id: id, $or: [{ lastMessageAt: null }, { lastMessageAt: { $lte: new Date(final.sentAt.getTime() + 2000) } }] },
      { $set: { lastMessage: toLastMessage(final), lastMessageAt: final.sentAt } }
    )
    await WaConversationModel.updateOne({ _id: id, status: "closed" }, { $set: { status: "open" } })
  }
  await logActivity({
    type: failure ? "message.failed" : "message.sent",
    user,
    conversation: reference(conversation),
    detail: kindLabels[message.type] ?? "a message",
  })
  after(() => publishChange({ conversationIds: [id] }))
  return toMessageItem(final)
}

/** Links our message to WhatsApp's id. The webhook may have stored the same message a moment earlier. */
async function attachKey(message: WaMessage, keyId: string): Promise<void> {
  const attach = async (status: MessageStatus) => {
    await WaMessageModel.updateOne({ _id: message._id }, { $set: { keyId, error: null } })
    await WaMessageModel.updateOne({ _id: message._id, status: { $in: statusesBefore(status) } }, { $set: { status } })
  }
  try {
    await attach("sent")
  } catch (error) {
    if (!isDuplicateKey(error)) throw error
    const twin = await WaMessageModel.findOne({ instance: message.instance, keyId, _id: { $ne: message._id } }).select("sentBy status").lean()
    if (twin && !twin.sentBy) await WaMessageModel.deleteOne({ _id: twin._id })
    // Two equal messages sent at once swapped ids: the other one gets its own as soon as its request ends.
    else if (twin) await WaMessageModel.updateOne({ _id: twin._id }, { $unset: { keyId: 1 } })
    await attach(twin && !twin.sentBy && twin.status ? twin.status : "sent")
  }
}

/** An internal note. Shown in the chat, never sent to the customer. */
export async function addNote(user: CurrentUser, conversationId: string, input: { clientId: string; text: string }): Promise<MessageItem> {
  const { clientId, text } = outgoingSchema.parse({ ...input, text: input.text.trim() })
  if (!text) throw new ApiError(400, "Write the note first.")
  const conversation = await findConversation(user, conversationId)
  const note = await WaMessageModel.findOneAndUpdate(
    { clientId },
    {
      $setOnInsert: {
        instance: conversation.instance,
        conversation: conversationId,
        clientId,
        direction: "note",
        type: "note",
        body: text,
        sentBy: { user: user.id, name: user.name },
        sentAt: new Date(),
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  ).lean<WaMessage>()
  if (!note) throw new Error("Note was not stored")
  await logActivity({ type: "note.added", user, conversation: reference(conversation) })
  after(() => publishChange({ conversationIds: [conversationId] }))
  return toMessageItem(note)
}
