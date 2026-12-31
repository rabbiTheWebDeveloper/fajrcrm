import "server-only"

import type { QueryFilter } from "mongoose"

import { inboxViews, type InboxCategory, type InboxView, type LeadStage } from "@/config/crm"
import { ApiError } from "@/lib/api"
import { canSeeInbox, resolveInboxes, visibleChats } from "@/lib/inbox-access"
import { formatPhone, normalizePhone } from "@/lib/phone"
import { toUserRole, type CurrentUser } from "@/lib/session"
import { CrmActivityModel } from "@/model/crm-activity-model"
import { UserModel } from "@/model/user-model"
import { WaConversationModel, type WaConversation } from "@/model/wa-conversation-model"
import { WaMessageModel, type WaMessage } from "@/model/wa-message-model"
import { dbConnect } from "@/service/mongo"
import { listNumbers } from "@/service/whatsapp/numbers"
import { photoPath } from "@/service/whatsapp/profiles"

import { describeActivity } from "@/lib/activity-text"
import type { ChatEvent, ConversationItem, InboxFilter, InboxSummary, MessageItem, Page, Teammate } from "./types"

const CONVERSATION_PAGE = 40
const MESSAGE_PAGE = 50

export function getTitle(conversation: Pick<WaConversation, "name" | "pushName" | "phone">): string {
  return (
    conversation.name || conversation.pushName || (conversation.phone ? formatPhone(conversation.phone) : "Hidden number")
  )
}

export function toConversationItem(doc: WaConversation): ConversationItem {
  return {
    id: String(doc._id),
    numberId: doc.instance,
    title: getTitle(doc),
    name: doc.name,
    whatsappName: doc.pushName,
    photo: photoPath(doc),
    phone: doc.phone ?? null,
    email: doc.email,
    stage: (doc.stage as LeadStage | null) ?? null,
    category: (doc.category as InboxCategory | null) ?? null,
    status: doc.status,
    assignedTo: doc.assignedTo ? { id: String(doc.assignedTo.user), name: doc.assignedTo.name } : null,
    unreadCount: doc.unreadCount,
    lastReadBy: doc.lastReadBy
      ? { id: String(doc.lastReadBy.user), name: doc.lastReadBy.name, at: doc.lastReadBy.at.toISOString() }
      : null,
    lastMessageAt: doc.lastMessageAt?.toISOString() ?? null,
    lastMessage: doc.lastMessage
      ? {
          type: doc.lastMessage.type as MessageItem["type"],
          body: doc.lastMessage.body,
          direction: doc.lastMessage.direction,
          status: (doc.lastMessage.status as MessageItem["status"]) ?? null,
          sentByName: doc.lastMessage.sentByName ?? null,
        }
      : null,
  }
}

export function toMessageItem(doc: WaMessage): MessageItem {
  return {
    id: String(doc._id),
    clientId: doc.clientId ?? null,
    direction: doc.direction,
    type: doc.type,
    body: doc.body,
    media: doc.media
      ? {
          mimetype: doc.media.mimetype,
          fileName: doc.media.fileName,
          size: doc.media.size ?? null,
          width: doc.media.width ?? null,
          height: doc.media.height ?? null,
          seconds: doc.media.seconds ?? null,
        }
      : null,
    quoted: doc.quoted ? { type: doc.quoted.type as MessageItem["type"], body: doc.quoted.body } : null,
    reactions: [doc.reactionIn, doc.reactionOut].filter((emoji): emoji is string => Boolean(emoji)),
    status: doc.status ?? null,
    error: doc.error ?? null,
    sentBy: doc.sentBy ? { id: String(doc.sentBy.user), name: doc.sentBy.name } : null,
    readBy: doc.readBy.map((mark) => ({ id: String(mark.user), name: mark.name, at: mark.at.toISOString() })),
    sentAt: doc.sentAt.toISOString(),
    edited: Boolean(doc.editedAt),
    deleted: Boolean(doc.deletedAt),
  }
}

const toCursor = (at: Date, id: unknown) => `${at.getTime()}_${id}`

function parseCursor(cursor: string | null): { at: Date; id: string } | null {
  const match = cursor?.match(/^(\d{1,15})_([a-f\d]{24})$/)
  return match ? { at: new Date(Number(match[1])), id: match[2] } : null
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export async function getConversations(
  user: CurrentUser,
  {
    view,
    filter,
    search,
    number,
    cursor,
  }: { view: InboxView | null; filter: InboxFilter; search: string; number: string | null; cursor: string | null }
): Promise<Page<ConversationItem>> {
  await dbConnect()
  const conditions: QueryFilter<WaConversation>[] = [visibleChats(user)]

  // A search looks in every inbox this person has, so nobody misses a chat because of the inbox, tab or number they are on.
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i")
    const digits = normalizePhone(search) ?? search.replace(/\D/g, "").replace(/^0+/, "")
    conditions.push({
      $or: [
        { name: pattern },
        { pushName: pattern },
        { email: pattern },
        ...(digits.length >= 3 ? [{ phone: new RegExp(digits) }] : []),
      ],
    })
  } else {
    conditions.push({ status: filter === "closed" ? "closed" : "open" })
    if (view) conditions.push({ category: view === "unsorted" ? null : view })
    if (filter === "unread") conditions.push({ unreadCount: { $gt: 0 } })
    if (filter === "waiting") conditions.push({ "lastMessage.direction": "in" })
    if (number) conditions.push({ instance: number })
    if (filter === "mine") conditions.push({ "assignedTo.user": user.id })
  }

  const after = parseCursor(cursor)
  if (after) {
    conditions.push({ $or: [{ lastMessageAt: { $lt: after.at } }, { lastMessageAt: after.at, _id: { $lt: after.id } }] })
  }

  const docs = await WaConversationModel.find({ $and: conditions })
    .sort({ lastMessageAt: -1, _id: -1 })
    .limit(CONVERSATION_PAGE + 1)
    .lean<WaConversation[]>()

  const items = docs.slice(0, CONVERSATION_PAGE)
  const last = items.at(-1)
  return {
    items: items.map(toConversationItem),
    nextCursor: docs.length > CONVERSATION_PAGE && last?.lastMessageAt ? toCursor(last.lastMessageAt, last._id) : null,
  }
}

/** Every read and change of a single chat goes through here, so nobody gets at a chat outside their inboxes. */
export async function findConversation(user: Pick<CurrentUser, "inboxes">, id: string): Promise<WaConversation> {
  await dbConnect()
  const doc = await WaConversationModel.findById(id).lean<WaConversation>()
  if (!doc) throw new ApiError(404, "This conversation does not exist.")
  if (!canSeeInbox(user, doc.category)) throw new ApiError(403, "This chat is in an inbox you can't open. Ask a super admin for access.")
  return doc
}

/** Newest first. */
export async function getMessages(user: CurrentUser, conversationId: string, cursor: string | null): Promise<Page<MessageItem>> {
  await findConversation(user, conversationId)
  const before = parseCursor(cursor)
  const docs = await WaMessageModel.find({
    conversation: conversationId,
    ...(before ? { $or: [{ sentAt: { $lt: before.at } }, { sentAt: before.at, _id: { $lt: before.id } }] } : {}),
  })
    .sort({ sentAt: -1, _id: -1 })
    .limit(MESSAGE_PAGE + 1)
    .lean<WaMessage[]>()

  const items = docs.slice(0, MESSAGE_PAGE)
  const last = items.at(-1)
  return {
    items: items.map(toMessageItem),
    nextCursor: docs.length > MESSAGE_PAGE && last ? toCursor(last.sentAt, last._id) : null,
  }
}

export async function getSummary(user: CurrentUser): Promise<InboxSummary> {
  const numbers = await listNumbers()
  const unread = await WaConversationModel.aggregate<{ _id: InboxCategory | null; count: number }>([
    { $match: { ...visibleChats(user), status: "open", unreadCount: { $gt: 0 } } },
    { $group: { _id: { $ifNull: ["$category", null] }, count: { $sum: 1 } } },
  ])
  const countOf = (view: InboxView) => unread.find((item) => (item._id ?? "unsorted") === view)?.count ?? 0
  return {
    unreadChats: unread.reduce((sum, item) => sum + item.count, 0),
    unreadByInbox: Object.fromEntries(inboxViews.map((view) => [view, countOf(view)])) as Record<InboxView, number>,
    numbers: numbers.map(({ _id, label, state }) => ({ id: _id, label, state })),
    imported: numbers.some((number) => number.importedAt),
  }
}

export async function getTeammates(): Promise<Teammate[]> {
  await dbConnect()
  const users = await UserModel.find({ isActive: true }).select("fullName role inboxes").sort({ fullName: 1 }).lean()
  return users.map((user) => ({
    id: String(user._id),
    name: user.fullName,
    inboxes: resolveInboxes(toUserRole(user.role), user.inboxes),
  }))
}

export async function getChatEvents(user: CurrentUser, conversationId: string): Promise<ChatEvent[]> {
  await findConversation(user, conversationId)
  const docs = await CrmActivityModel.find({ conversation: conversationId }).sort({ at: -1, _id: -1 }).limit(30).lean()
  return docs.map((doc) => ({
    id: String(doc._id),
    userName: doc.userName,
    text: describeActivity({ type: doc.type, count: doc.count ?? null, detail: doc.detail ?? null, conversationName: null }),
    at: doc.at.toISOString(),
  }))
}
