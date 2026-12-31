import type { messageStatuses, messageTypes } from "@/model/wa-message-model"

/** Reads Evolution API v2 message records. No database or network here. */

export type MessageType = (typeof messageTypes)[number]
export type MessageStatus = (typeof messageStatuses)[number]

export type RawKey = {
  id?: string
  fromMe?: boolean
  remoteJid?: string
  /** The person's other address: the phone number when remoteJid is a hidden "@lid", or the reverse. */
  remoteJidAlt?: string
}

export type RawMessage = {
  key?: RawKey
  pushName?: string | null
  status?: string
  message?: Record<string, unknown> | null
  contextInfo?: { stanzaId?: string; quotedMessage?: Record<string, unknown> } | null
  messageType?: string
  messageTimestamp?: number | string | { low: number }
  MessageUpdate?: { status?: string }[]
}

export type RawContact = { remoteJid?: string; pushName?: string | null; profilePicUrl?: string | null }

type ParsedMedia = {
  mimetype: string
  fileName: string
  size: number | null
  width: number | null
  height: number | null
  seconds: number | null
}

export type ParsedMessage = {
  kind: "message"
  keyId: string
  /** Address to file the message under, then the person's other address if known. */
  jid: string
  altJid: string | null
  fromMe: boolean
  pushName: string
  type: MessageType
  body: string
  media: ParsedMedia | null
  quoted: { keyId: string | null; type: MessageType; body: string } | null
  status: MessageStatus | null
  /** A customer message that was already read, on the phone or by us. */
  alreadyRead: boolean
  sentAt: Date
}

export type ParsedReaction = {
  kind: "reaction"
  targetKeyId: string
  fromMe: boolean
  /** Null when the reaction was taken back. */
  emoji: string | null
}

type Content = { type: MessageType; body: string; media: ParsedMedia | null }
type Node = Record<string, unknown>

const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null
const text = (value: unknown): string => (typeof value === "string" ? value : "")

function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value === "string" && value !== "") return toNumber(Number(value))
  // Large numbers arrive as { low, high, unsigned }.
  if (isNode(value) && typeof value.low === "number") return (Number(value.high) || 0) * 2 ** 32 + (value.low >>> 0)
  return null
}

const WRAPPERS = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
  "associatedChildMessage",
  "editedMessage",
]

/** Housekeeping WhatsApp sends between devices. Nothing a person wrote. */
const SILENT = new Set([
  "protocolMessage",
  "senderKeyDistributionMessage",
  "messageContextInfo",
  "albumMessage",
  "pollUpdateMessage",
  "encReactionMessage",
  "messageHistoryNotice",
  "messageHistoryBundle",
  "keepInChatMessage",
  "pinInChatMessage",
  "callLogMesssage",
  "call",
  "placeholderMessage",
  "deviceSentMessage",
  "stickerSyncRmrMessage",
])

function unwrap(message: Node): Node {
  let current = message
  for (let depth = 0; depth < 5; depth++) {
    const wrapper = WRAPPERS.find((name) => isNode(current[name]) && isNode((current[name] as Node).message))
    if (!wrapper) break
    current = (current[wrapper] as Node).message as Node
  }
  return current
}

function parseMedia(node: Node): ParsedMedia {
  return {
    mimetype: text(node.mimetype),
    fileName: text(node.fileName) || text(node.title),
    size: toNumber(node.fileLength),
    width: toNumber(node.width),
    height: toNumber(node.height),
    seconds: toNumber(node.seconds),
  }
}

/** Returns null for messages that carry nothing to show. */
export function parseContent(raw: Node | null | undefined): Content | null {
  if (!isNode(raw)) return null
  const message = unwrap(raw)
  const get = (name: string) => (isNode(message[name]) ? (message[name] as Node) : null)
  const plain = (body: string, type: MessageType = "text"): Content => ({ type, body, media: null })

  if (typeof message.conversation === "string" && message.conversation) return plain(message.conversation)
  const extended = get("extendedTextMessage")
  if (extended) return plain(text(extended.text))

  for (const [name, type] of [
    ["imageMessage", "image"],
    ["videoMessage", "video"],
    ["ptvMessage", "video"],
    ["audioMessage", "audio"],
    ["documentMessage", "document"],
    ["stickerMessage", "sticker"],
  ] as const) {
    const node = get(name)
    if (node) return { type, body: text(node.caption), media: parseMedia(node) }
  }

  const location = get("locationMessage") ?? get("liveLocationMessage")
  if (location) {
    const label = [text(location.name), text(location.address)].filter(Boolean).join(", ")
    const point = `https://maps.google.com/?q=${toNumber(location.degreesLatitude)},${toNumber(location.degreesLongitude)}`
    return plain(label ? `${label}\n${point}` : point, "location")
  }

  const contacts = get("contactMessage")
    ? [get("contactMessage") as Node]
    : ((get("contactsArrayMessage")?.contacts as Node[] | undefined) ?? null)
  if (contacts) {
    const lines = contacts.map((contact) => {
      const phone = text(contact.vcard).match(/TEL[^:\n]*:([^\r\n]+)/)?.[1]?.trim()
      return [text(contact.displayName), phone].filter(Boolean).join(" · ")
    })
    return plain(lines.join("\n"), "contact")
  }

  const poll = get("pollCreationMessage") ?? get("pollCreationMessageV2") ?? get("pollCreationMessageV3")
  if (poll) {
    const options = Array.isArray(poll.options) ? poll.options.map((option) => `• ${text((option as Node).optionName)}`) : []
    return plain([text(poll.name), ...options].join("\n"), "poll")
  }

  const reply =
    text(get("buttonsResponseMessage")?.selectedDisplayText) ||
    text(get("templateButtonReplyMessage")?.selectedDisplayText) ||
    text(get("listResponseMessage")?.title)
  if (reply) return plain(reply)

  const hydrated = get("templateMessage")?.hydratedTemplate ?? get("templateMessage")?.hydratedFourRowTemplate
  const template = text(get("buttonsMessage")?.contentText) || (isNode(hydrated) ? text(hydrated.hydratedContentText) : "")
  if (template) return plain(template)

  const names = Object.keys(message).filter((name) => message[name] != null && !SILENT.has(name))
  // Fields Evolution adds next to the content, such as "mediaUrl" or "base64", are not messages.
  return names.some((name) => name.endsWith("Message") || /MessageV\d$/.test(name)) ? plain("", "unsupported") : null
}

const STATUSES: Record<string, MessageStatus> = {
  ERROR: "failed",
  PENDING: "pending",
  SERVER_ACK: "sent",
  DELIVERY_ACK: "delivered",
  READ: "read",
  PLAYED: "played",
}

export function parseStatus(status: string | undefined): MessageStatus | null {
  return (status && STATUSES[status]) || null
}

const STATUS_RANK: MessageStatus[] = ["failed", "pending", "sent", "delivered", "read", "played"]

/** Statuses that `next` may replace. Updates can arrive out of order, so a status never goes back. */
export function statusesBefore(next: MessageStatus): MessageStatus[] {
  if (next === "failed") return ["pending"]
  return STATUS_RANK.slice(0, STATUS_RANK.indexOf(next))
}

export const isPhoneJid = (jid: string) => /^\d+@s\.whatsapp\.net$/.test(jid)
const isPersonJid = (jid: string) => isPhoneJid(jid) || /^\d+@lid$/.test(jid)
/** Drops the device part: "88017…:12@s.whatsapp.net" becomes "88017…@s.whatsapp.net". */
export const cleanJid = (jid: string) => jid.replace(/:\d+(?=@)/, "").replace(/@c\.us$/, "@s.whatsapp.net")

/** Evolution fills in the address itself when it has no name. That is not a name, and for hidden numbers misleading. */
export function contactName(name: string | null | undefined, jids: string[]): string {
  const trimmed = (name ?? "").trim()
  return jids.some((jid) => jid.split("@")[0] === trimmed.replace(/^\+/, "")) ? "" : trimmed
}

/** Null for groups, status updates, channels and housekeeping messages: the inbox is one-to-one chats only. */
export function parseMessage(raw: RawMessage): ParsedMessage | ParsedReaction | null {
  const key = raw.key
  if (!key?.id || !key.remoteJid) return null

  const jid = cleanJid(key.remoteJid)
  if (!isPersonJid(jid) || jid === "0@s.whatsapp.net") return null

  const reaction = isNode(raw.message) ? unwrap(raw.message).reactionMessage : null
  if (isNode(reaction)) {
    const target = isNode(reaction.key) ? text(reaction.key.id) : ""
    return target
      ? { kind: "reaction", targetKeyId: target, fromMe: Boolean(key.fromMe), emoji: text(reaction.text) || null }
      : null
  }

  const content = parseContent(raw.message)
  if (!content) return null

  const alt = key.remoteJidAlt ? cleanJid(key.remoteJidAlt) : null
  const fromMe = Boolean(key.fromMe)
  const updates = (raw.MessageUpdate ?? []).map((update) => parseStatus(update.status)).filter((status) => status !== null)
  const status = [parseStatus(raw.status), ...updates].reduce<MessageStatus | null>(
    (best, next) => (next && (!best || STATUS_RANK.indexOf(next) > STATUS_RANK.indexOf(best)) ? next : best),
    null
  )

  const quotedNode = raw.contextInfo?.quotedMessage
  const quoted = quotedNode ? parseContent(quotedNode) : null

  return {
    kind: "message",
    keyId: key.id,
    jid,
    altJid: alt && isPersonJid(alt) && alt !== jid ? alt : null,
    fromMe,
    // Evolution puts "Você" (Portuguese for "you") on our own messages.
    pushName: fromMe ? "" : (raw.pushName ?? "").trim(),
    ...content,
    quoted: quoted ? { keyId: raw.contextInfo?.stanzaId ?? null, type: quoted.type, body: quoted.body.slice(0, 300) } : null,
    status: fromMe ? (status ?? "sent") : null,
    alreadyRead: !fromMe && (status === "read" || status === "played"),
    sentAt: new Date((toNumber(raw.messageTimestamp) ?? Date.now() / 1000) * 1000),
  }
}
