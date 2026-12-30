export type ConnectionStatus = {
  state: "open" | "connecting" | "close" | "unreachable"
  /** Why WhatsApp can't be reached, in plain words. */
  problem: string | null
  phone: string | null
  profileName: string | null
  webhook: { active: boolean; expectedUrl: string | null; lastCallAt: string | null }
  sendReadReceipts: boolean
  importedAt: string | null
  importedMessages: number
}
