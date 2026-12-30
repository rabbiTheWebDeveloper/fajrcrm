export const INBOX_CHANNEL = "private-crm-inbox"
export const INBOX_EVENT = "change"
/** One presence channel per open chat shows which teammates are looking at it. */
export const VIEWING_CHANNEL_PREFIX = "presence-crm-chat-"

export type InboxChange = {
  /** Changed chats. Empty when too many changed to list. */
  conversationIds: string[]
  /** The WhatsApp connection itself changed. */
  connection?: boolean
}
