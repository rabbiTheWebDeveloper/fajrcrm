import "server-only"

import type { Types } from "mongoose"

import { WaConversationModel } from "@/model/wa-conversation-model"
import { WaMessageModel, type WaMessage } from "@/model/wa-message-model"
import { dbConnect } from "@/service/mongo"

import { recountUnread, resolveConversations } from "./conversations"
import {
  parseContent,
  parseMessage,
  statusesBefore,
  type MessageStatus,
  type ParsedMessage,
  type ParsedReaction,
  type RawMessage,
} from "./parse"

const unique = (ids: (Types.ObjectId | string)[]) => [...new Set(ids.map(String))]

/**
 * A message we sent from the CRM can come back from WhatsApp before our own request has finished (or after it
 * timed out). Recognise it, so it is not stored twice and its sender stays known.
 */
async function claimOwnMessage(message: ParsedMessage, conversation: Types.ObjectId): Promise<boolean> {
  const claimed = await WaMessageModel.findOneAndUpdate(
    {
      conversation,
      direction: "out",
      keyId: { $exists: false },
      status: { $in: ["pending", "failed"] },
      type: message.type,
      body: message.body,
      sentAt: { $gt: new Date(message.sentAt.getTime() - 5 * 60_000), $lt: new Date(message.sentAt.getTime() + 60_000) },
    },
    { $set: { keyId: message.keyId, status: message.status, error: null } },
    { sort: { sentAt: 1 } }
  )
  return claimed !== null
}

type NewMessage = { message: ParsedMessage; conversation: Types.ObjectId; unread: boolean }

async function insertMessages(instance: string, rows: NewMessage[]): Promise<Set<number>> {
  if (rows.length === 0) return new Set()
  const operations = rows.map(({ message, conversation, unread }) => ({
    updateOne: {
      filter: { instance, keyId: message.keyId },
      update: {
        $setOnInsert: {
          conversation,
          instance,
          keyId: message.keyId,
          remoteJid: message.jid,
          direction: message.fromMe ? ("out" as const) : ("in" as const),
          type: message.type,
          body: message.body,
          media: message.media,
          quoted: message.quoted,
          status: message.status,
          sentAt: message.sentAt,
          unread,
        },
      },
      upsert: true,
    },
  }))

  try {
    const result = await WaMessageModel.bulkWrite(operations, { ordered: false })
    return new Set(Object.keys(result.upsertedIds).map(Number))
  } catch (error) {
    // The same message arrived twice at once. The other request stored it; keep what this one added.
    const failure = error as { writeErrors?: unknown; result?: { upsertedIds?: Record<number, unknown> } }
    const errors = Array.isArray(failure.writeErrors) ? failure.writeErrors : [failure.writeErrors]
    if (!errors.length || errors.some((item) => (item as { code?: number })?.code !== 11000)) throw error
    return new Set(Object.keys(failure.result?.upsertedIds ?? {}).map(Number))
  }
}

async function applyReactions(instance: string, reactions: ParsedReaction[]): Promise<Types.ObjectId[]> {
  const changed: Types.ObjectId[] = []
  for (const reaction of reactions) {
    const target = await WaMessageModel.findOneAndUpdate(
      { instance, keyId: reaction.targetKeyId },
      { $set: { [reaction.fromMe ? "reactionOut" : "reactionIn"]: reaction.emoji } }
    )
      .select("conversation")
      .lean()
    if (target) changed.push(target.conversation)
  }
  return changed
}

/**
 * Stores messages one of our numbers got from Evolution, in any order and any number of times.
 * `live` is for messages arriving now: they can be unread and reopen a closed chat. History never does either.
 * Returns the ids of the chats that changed.
 */
export async function ingestMessages(
  raw: RawMessage[],
  { instance, live }: { instance: string; live: boolean }
): Promise<string[]> {
  await dbConnect()
  const parsed = raw.map(parseMessage).filter((item) => item !== null)
  const messages = parsed
    .filter((item) => item.kind === "message")
    .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime())
  const reactions = parsed.filter((item) => item.kind === "reaction")
  if (parsed.length === 0) return []

  const conversations = await resolveConversations(messages, { instance, live })
  const conversationOf = (message: ParsedMessage) => {
    const conversation = conversations.get(message.jid)
    if (!conversation) throw new Error("Message without a chat")
    return conversation._id
  }

  const known = new Map(
    (
      await WaMessageModel.find({ instance, keyId: { $in: messages.map((message) => message.keyId) } })
        .select("keyId status unread conversation")
        .lean()
    ).map((item) => [item.keyId, item])
  )
  const changed: Types.ObjectId[] = []
  const readElsewhere: Types.ObjectId[] = []

  const rows: NewMessage[] = []
  for (const message of messages) {
    const existing = known.get(message.keyId)
    if (existing) {
      if (message.status && message.status !== "sent" && message.status !== existing.status) {
        const conversationId = await applyStatus(instance, message.keyId, message.status)
        if (conversationId) changed.push(conversationId)
      }
      if (message.alreadyRead && existing.unread) {
        await WaMessageModel.updateOne({ _id: existing._id }, { $set: { unread: false } })
        readElsewhere.push(existing.conversation)
      }
      continue
    }
    const conversation = conversationOf(message)
    if (live && message.fromMe && (await claimOwnMessage(message, conversation))) {
      changed.push(conversation)
      continue
    }
    rows.push({ message, conversation, unread: live && !message.fromMe && !message.alreadyRead })
  }

  const inserted = await insertMessages(instance, rows)
  const newest = new Map<string, (typeof rows)[number]>()
  const answeredAt = new Map<string, { conversation: Types.ObjectId; at: Date }>()
  const reopened: Types.ObjectId[] = []
  rows.forEach((row, index) => {
    if (!inserted.has(index)) return
    changed.push(row.conversation)
    newest.set(String(row.conversation), row)
    if (live && row.message.fromMe) {
      answeredAt.set(String(row.conversation), { conversation: row.conversation, at: row.message.sentAt })
    }
    if (live && !row.message.fromMe) reopened.push(row.conversation)
  })

  if (newest.size > 0) {
    await WaConversationModel.bulkWrite(
      [...newest.values()].map(({ message, conversation }) => ({
        updateOne: {
          filter: { _id: conversation, $or: [{ lastMessageAt: null }, { lastMessageAt: { $lte: message.sentAt } }] },
          update: {
            $set: {
              lastMessageAt: message.sentAt,
              lastMessage: {
                type: message.type,
                body: message.body.slice(0, 200),
                direction: message.fromMe ? ("out" as const) : ("in" as const),
                status: message.status,
                keyId: message.keyId,
                sentByName: null,
              },
            },
          },
        },
      }))
    )
  }

  // Someone answered from the phone, so they have seen what came before.
  for (const { conversation, at } of answeredAt.values()) {
    await WaMessageModel.updateMany({ conversation, unread: true, sentAt: { $lte: at } }, { $set: { unread: false } })
  }
  if (reopened.length > 0) {
    await WaConversationModel.updateMany({ _id: { $in: reopened }, status: "closed" }, { $set: { status: "open" } })
  }
  if (live) {
    await recountUnread([...newest.values()].map((row) => row.conversation).concat(readElsewhere))
  }

  changed.push(...readElsewhere, ...(await applyReactions(instance, reactions)))
  return unique(changed)
}

/** Moves a message forward to sent, delivered, read… Returns the chat when something changed. */
export async function applyStatus(
  instance: string,
  keyId: string,
  status: MessageStatus
): Promise<Types.ObjectId | null> {
  const message = await WaMessageModel.findOneAndUpdate(
    { instance, keyId, direction: "out", status: { $in: [...statusesBefore(status), null] } },
    { $set: { status } }
  )
    .select("conversation")
    .lean()
  if (!message) return null
  await WaConversationModel.updateOne(
    { _id: message.conversation, "lastMessage.keyId": keyId },
    { $set: { "lastMessage.status": status } }
  )
  return message.conversation
}

/** The customer's message was read on the phone or another device. */
export async function applyReadElsewhere(instance: string, keyId: string): Promise<Types.ObjectId | null> {
  const message = await WaMessageModel.findOne({ instance, keyId, direction: "in" }).select("conversation sentAt").lean()
  if (!message) return null
  const result = await WaMessageModel.updateMany(
    { conversation: message.conversation, unread: true, sentAt: { $lte: message.sentAt } },
    { $set: { unread: false } }
  )
  if (result.modifiedCount === 0) return null
  await recountUnread([message.conversation])
  return message.conversation
}

async function refreshLastMessage(message: WaMessage, body: string): Promise<void> {
  await WaConversationModel.updateOne(
    { _id: message.conversation, "lastMessage.keyId": message.keyId },
    { $set: { "lastMessage.body": body.slice(0, 200) } }
  )
}

export async function applyEdit(
  instance: string,
  keyId: string,
  content: Record<string, unknown>
): Promise<Types.ObjectId | null> {
  const parsed = parseContent(content)
  if (!parsed) return null
  const message = await WaMessageModel.findOneAndUpdate(
    { instance, keyId, deletedAt: null },
    { $set: { body: parsed.body, editedAt: new Date() } }
  ).lean<WaMessage>()
  if (!message) return null
  await refreshLastMessage(message, parsed.body)
  return message.conversation
}

/** The sender deleted it for everyone. The text goes too; the fact that there was a message stays. */
export async function applyDelete(instance: string, keyId: string): Promise<Types.ObjectId | null> {
  const message = await WaMessageModel.findOneAndUpdate(
    { instance, keyId, deletedAt: null },
    { $set: { deletedAt: new Date(), body: "", media: null, quoted: null, unread: false } }
  ).lean<WaMessage>()
  if (!message) return null
  await refreshLastMessage(message, "Deleted message")
  await recountUnread([message.conversation])
  return message.conversation
}
