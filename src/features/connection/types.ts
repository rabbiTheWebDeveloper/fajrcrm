import type { InboxCategory } from "@/config/crm"

export type ConnectionStatus = {
  state: "open" | "connecting" | "close" | "unreachable"
  /** Why WhatsApp can't be reached, in plain words. */
  problem: string | null
  phone: string | null
  profileName: string | null
  webhook: {
    active: boolean
    /** Host of another program that gets the messages now. Switching ours on replaces it. */
    otherHost: string | null
    lastCallAt: string | null
  }
  sendReadReceipts: boolean
  /** Inbox that new chats on this number start in. */
  category: InboxCategory | null
  /** Chats on this number that are in no inbox yet. */
  unsortedChats: number
  importedAt: string | null
  importedMessages: number
}

export type NumberItem = {
  id: string
  label: string
  /** Created from the CRM. Removing it also deletes it on the WhatsApp server. */
  managed: boolean
}
