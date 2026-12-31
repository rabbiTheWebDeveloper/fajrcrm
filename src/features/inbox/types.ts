import type { InboxCategory, InboxView, LeadStage } from "@/config/crm"
import type { MessageStatus, MessageType } from "@/service/whatsapp/parse"

export type { MessageStatus, MessageType }

export type Person = { id: string; name: string }
/** Someone a chat can be assigned to, as long as they can open its inbox. */
export type Teammate = Person & { inboxes: InboxView[] }
export type ReadMark = Person & { at: string }

export type ConversationItem = {
  id: string
  /** Our WhatsApp number this chat is on. */
  numberId: string
  /** Best name we have: the team's own, then WhatsApp's, then the number. */
  title: string
  name: string
  whatsappName: string
  /** Address of their WhatsApp photo. Null when there is none to see. */
  photo: string | null
  /** Null while WhatsApp hides the number. */
  phone: string | null
  email: string
  stage: LeadStage | null
  /** Null while nobody has sorted it. */
  category: InboxCategory | null
  status: "open" | "closed"
  assignedTo: Person | null
  unreadCount: number
  lastReadBy: ReadMark | null
  lastMessageAt: string | null
  lastMessage: {
    type: MessageType
    body: string
    direction: "in" | "out"
    status: MessageStatus | null
    sentByName: string | null
  } | null
}

/** Who is behind a number someone wants to write to. */
export type PersonPreview = {
  phone: string
  name: string | null
  photo: string | null
  /** The chat we already have with them on this number. */
  chatId: string | null
}

type MessageMedia = {
  mimetype: string
  fileName: string
  size: number | null
  width: number | null
  height: number | null
  seconds: number | null
}

export type MessageItem = {
  id: string
  clientId: string | null
  direction: "in" | "out" | "note"
  type: MessageType
  body: string
  media: MessageMedia | null
  quoted: { type: MessageType; body: string } | null
  reactions: string[]
  status: MessageStatus | null
  error: string | null
  /** Teammate who sent it. Null on our messages that were sent from the phone. */
  sentBy: Person | null
  readBy: ReadMark[]
  sentAt: string
  edited: boolean
  deleted: boolean
}

export type Page<T> = { items: T[]; nextCursor: string | null }

export const inboxFilters = ["all", "unread", "waiting", "mine", "closed"] as const
export type InboxFilter = (typeof inboxFilters)[number]

/** One of our WhatsApp numbers. */
export type InboxNumber = {
  id: string
  label: string
  state: "open" | "connecting" | "close" | "unreachable" | "unknown"
}

export type InboxSummary = {
  unreadChats: number
  unreadByInbox: Record<InboxView, number>
  numbers: InboxNumber[]
  /** Old messages have been copied from at least one number. */
  imported: boolean
}

export type ChatEvent = { id: string; text: string; userName: string; at: string }

export const MAX_FILE_BYTES = 16 * 1024 * 1024
export const MAX_TEXT_LENGTH = 4096
