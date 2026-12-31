import "server-only"

import { createHash } from "node:crypto"

import type { AnyBulkWriteOperation } from "mongodb"
import type { Types } from "mongoose"

import { publishChange } from "@/lib/realtime"
import { WaConversationModel, type WaConversation } from "@/model/wa-conversation-model"
import { WaSyncModel } from "@/model/wa-sync-model"

import type { EvolutionClient } from "./evolution"
import { clientFor, findNumber } from "./numbers"
import { cleanJid, contactName, type RawContact } from "./parse"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const MAX_PHOTO_BYTES = 5 * 1024 * 1024

/**
 * Checks a photo link and says when to ask for it again. WhatsApp's links stop working after some days; the "oe" in
 * them is that moment. Null for links that have run out, and for anything that is not WhatsApp's own photo server,
 * because the CRM's server opens these links itself.
 */
export function readPhotoLink(link: string | null | undefined): { photoUrl: string; photoNextAt: Date } | null {
  if (!link || !URL.canParse(link)) return null
  const url = new URL(link)
  if (url.protocol !== "https:" || url.port || !url.hostname.endsWith(".whatsapp.net")) return null

  const now = Date.now()
  const endsAt = parseInt(url.searchParams.get("oe") ?? "", 16) * 1000 || now + 30 * DAY
  if (endsAt <= now + MINUTE) return null
  return { photoUrl: link, photoNextAt: new Date(Math.max(now + HOUR, Math.min(now + 7 * DAY, endsAt - HOUR))) }
}

/** Where browsers get someone's photo. Changes with the photo, so it can be cached for long. */
export function photoPath({ _id, photoUrl }: Pick<WaConversation, "_id" | "photoUrl">): string | null {
  if (!photoUrl || !URL.canParse(photoUrl)) return null
  // The part after "?" is only the permission to open it, which changes while the photo stays the same.
  const version = createHash("sha256").update(new URL(photoUrl).pathname).digest("hex").slice(0, 12)
  return `/api/inbox/conversations/${_id}/photo?v=${version}`
}

export type Photo = { bytes: ArrayBuffer; type: string }

export async function downloadPhoto(link: string): Promise<Photo | null> {
  if (!readPhotoLink(link)) return null
  try {
    const response = await fetch(link, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000) })
    const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? ""
    if (!response.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return null
    if (Number(response.headers.get("content-length") ?? 0) > MAX_PHOTO_BYTES) return null
    const bytes = await response.arrayBuffer()
    return bytes.byteLength > 0 && bytes.byteLength <= MAX_PHOTO_BYTES ? { bytes, type } : null
  } catch {
    return null
  }
}

/** Asks WhatsApp for the current photo. Returns the new link, or "" when there is none to see. */
async function askForPhoto(client: EvolutionClient, conversation: Pick<WaConversation, "_id" | "jid">): Promise<string> {
  const found = readPhotoLink(await client.getPhotoUrl(conversation.jid))
  // "None" can also mean that WhatsApp was too busy to say, so it is asked again before long.
  const set = found ?? { photoUrl: "", photoNextAt: new Date(Date.now() + DAY) }
  await WaConversationModel.updateOne({ _id: conversation._id }, { $set: set })
  return set.photoUrl
}

const isDue = (now: Date) => ({ $or: [{ photoNextAt: null }, { photoNextAt: { $lte: now } }] })

/** Reserves the photo of a chat, so several open browsers don't make WhatsApp answer the same question. */
async function refreshIfDue(client: EvolutionClient, id: Types.ObjectId): Promise<boolean> {
  const now = new Date()
  const before = await WaConversationModel.findOneAndUpdate(
    { _id: id, ...isDue(now) },
    { $set: { photoNextAt: new Date(now.getTime() + 10 * MINUTE) } }
  ).lean<WaConversation>()
  if (!before) return false
  return (await askForPhoto(client, before)) !== before.photoUrl
}

/** For a chat someone just opened: its photo should not have to wait its turn. */
export async function refreshPhoto(conversation: Pick<WaConversation, "_id" | "instance" | "photoNextAt">): Promise<void> {
  if (conversation.photoNextAt && conversation.photoNextAt.getTime() > Date.now()) return
  // While disconnected, WhatsApp says "no photo" for everyone.
  if ((await findNumber(conversation.instance))?.state !== "open") return
  if (await refreshIfDue(await clientFor(conversation.instance), conversation._id)) {
    await publishChange({ conversationIds: [String(conversation._id)] })
  }
}

/** The photo itself. A link that stopped working early is replaced once. */
export async function loadPhoto(conversation: WaConversation): Promise<Photo | null> {
  if (!conversation.photoUrl) return null
  const photo = await downloadPhoto(conversation.photoUrl)
  if (photo) return photo
  if ((await findNumber(conversation.instance))?.state !== "open") return null
  const link = await askForPhoto(await clientFor(conversation.instance), conversation)
  return link ? downloadPhoto(link) : null
}

/** What a contact record adds to a chat: a name where we have none, and a newer photo. */
function getImprovements(
  chat: Pick<WaConversation, "jids" | "pushName" | "photoUrl" | "photoNextAt">,
  contacts: RawContact[]
): Partial<WaConversation> {
  const set: Partial<WaConversation> = {}
  const nameOf = (value: string | null | undefined) => contactName(value, chat.jids)

  const name = nameOf(chat.pushName) || contacts.map((contact) => nameOf(contact.pushName)).find(Boolean) || ""
  if (name !== chat.pushName) set.pushName = name

  const isCurrent = chat.photoUrl && chat.photoNextAt && chat.photoNextAt.getTime() > Date.now()
  const photo = isCurrent ? null : contacts.map((contact) => readPhotoLink(contact.profilePicUrl)).find((link) => link !== null)
  if (photo) Object.assign(set, photo)
  return set
}

/** Takes over names and photos the WhatsApp server already knows. One call for everyone, and WhatsApp is not asked. */
export async function syncContacts(client: EvolutionClient): Promise<number> {
  const byJid = new Map<string, RawContact>()
  for (const contact of await client.findContacts()) if (contact.remoteJid) byJid.set(cleanJid(contact.remoteJid), contact)

  const chats = await WaConversationModel.find({ instance: client.instance })
    .select("jids pushName photoUrl photoNextAt")
    .lean<Pick<WaConversation, "_id" | "jids" | "pushName" | "photoUrl" | "photoNextAt">[]>()

  const changes: AnyBulkWriteOperation<WaConversation>[] = []
  for (const chat of chats) {
    const set = getImprovements(chat, chat.jids.map((jid) => byJid.get(jid)).filter((contact) => contact !== undefined))
    if (Object.keys(set).length > 0) changes.push({ updateOne: { filter: { _id: chat._id }, update: { $set: set } } })
  }
  if (changes.length > 0) await WaConversationModel.bulkWrite(changes as Parameters<typeof WaConversationModel.bulkWrite>[0], { ordered: false })
  return changes.length
}

/** One contact that WhatsApp says has changed. Returns the chat, if there is one and this is news. */
export async function applyContact(instance: string, contact: RawContact): Promise<Types.ObjectId | null> {
  if (!contact.remoteJid) return null
  const chat = await WaConversationModel.findOne({ instance, jids: cleanJid(contact.remoteJid) }).lean<WaConversation>()
  if (!chat) return null
  // This one is fresh from WhatsApp, so it wins over a photo that would still work.
  const set = { ...getImprovements(chat, [contact]), ...readPhotoLink(contact.profilePicUrl) }
  if (Object.keys(set).length === 0) return null
  await WaConversationModel.updateOne({ _id: chat._id }, { $set: set })
  return chat._id
}

/**
 * Keeps names and photos current in the background. Photos go a few at a time, most recent chats first: WhatsApp
 * restricts numbers that ask about many people at once.
 */
export async function refreshProfiles(client: EvolutionClient, photos: number): Promise<void> {
  const { instance } = client
  const now = new Date()

  const isTurn = await WaSyncModel.findOneAndUpdate(
    { _id: instance, $or: [{ contactsNextAt: null }, { contactsNextAt: { $lte: now } }] },
    { $set: { contactsNextAt: new Date(now.getTime() + 10 * MINUTE) } }
  ).lean()
  if (isTurn) {
    const changed = await syncContacts(client)
    await WaSyncModel.updateOne({ _id: instance }, { $set: { contactsNextAt: new Date(now.getTime() + 12 * HOUR) } })
    if (changed > 0) await publishChange({ conversationIds: [] })
  }

  const due = await WaConversationModel.find({ instance, ...isDue(now) }).sort({ lastMessageAt: -1 }).limit(photos).select("_id").lean()
  const changed: string[] = []
  for (const { _id } of due) if (await refreshIfDue(client, _id)) changed.push(String(_id))
  if (changed.length > 0) await publishChange({ conversationIds: changed })
}
