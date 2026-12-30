import "server-only"

import { publishChange } from "@/lib/realtime"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { WaMessageModel } from "@/model/wa-message-model"
import { WaSyncModel, type WaSync } from "@/model/wa-sync-model"

import { recountUnread } from "./conversations"
import type { EvolutionClient } from "./evolution"
import { ingestMessages } from "./ingest"
import { clientFor, listNumbers } from "./numbers"
import { cleanJid, type RawMessage } from "./parse"

const MINUTE = 60_000
const PULL_PAGE = 100
const PULL_MAX_PAGES = 30
const IMPORT_PAGE = 250

const timeOf = (message: RawMessage) => Number(message.messageTimestamp ?? 0) * 1000

function isWebhookLive(sync: Pick<WaSync, "lastWebhookAt">): boolean {
  return Boolean(sync.lastWebhookAt && Date.now() - sync.lastWebhookAt.getTime() < 30 * MINUTE)
}

/**
 * Fetches messages we have not stored yet. This is what fills the inbox while the webhook is not connected, and
 * the safety net for missed webhook calls when it is. Called often by open browsers; does the work at most once
 * per interval no matter how many people are online.
 */
export async function pullRecent(): Promise<void> {
  const numbers = await listNumbers()
  // One number that is down must not hold up the others.
  const results = await Promise.allSettled(numbers.map(pullNumber))
  for (const result of results) if (result.status === "rejected") console.error("Pull failed", result.reason)
}

async function pullNumber(current: WaSync): Promise<void> {
  const instance = current._id
  const now = Date.now()
  const interval = isWebhookLive(current) ? MINUTE : 8_000

  const claimed = await WaSyncModel.findOneAndUpdate(
    { _id: instance, removedAt: null, $or: [{ pulledAt: null }, { pulledAt: { $lte: new Date(now - interval) } }] },
    { $set: { pulledAt: new Date(now) } }
  ).lean<WaSync>()
  if (!claimed) return

  const client = await clientFor(instance)
  let state: WaSync["state"]
  try {
    state = await client.getState()
  } catch {
    state = "unreachable"
  }
  if (state !== claimed.state) {
    await WaSyncModel.updateOne({ _id: instance }, { $set: { state, stateAt: new Date() } })
    await publishChange({ conversationIds: [], connection: true })
  }
  if (state === "unreachable") return

  // Look back a little further than needed, as messages can reach the server late.
  const since = (claimed.pulledUntil?.getTime() ?? now) - 10 * MINUTE
  const fresh: RawMessage[] = []
  for (let page = 1; page <= PULL_MAX_PAGES; page++) {
    const { records } = await client.findMessages({ page, limit: PULL_PAGE })
    fresh.push(...records.filter((record) => timeOf(record) >= since))
    if (records.length < PULL_PAGE || records.some((record) => timeOf(record) < since)) break
  }

  // Newest first from the server; oldest first keeps messages of the same second in order.
  const conversationIds = await ingestMessages(fresh.reverse(), { instance, live: true })
  const newest = fresh.reduce((latest, record) => Math.max(latest, timeOf(record)), claimed.pulledUntil?.getTime() ?? now)
  await WaSyncModel.updateOne({ _id: instance }, { $max: { pulledUntil: new Date(Math.min(newest, now)) } })
  if (conversationIds.length > 0) {
    await publishChange({ conversationIds: conversationIds.length > 50 ? [] : conversationIds })
  }
}

export type ImportProgress = { page: number; pages: number; done: boolean; messages: number }

/** Copies one page of old messages. The browser calls this page by page, so it can show progress and be stopped. */
export async function importPage(instance: string, page: number): Promise<ImportProgress> {
  const client = await clientFor(instance)
  const { records, pages } = await client.findMessages({ page, limit: IMPORT_PAGE })
  await ingestMessages([...records].reverse(), { instance, live: false })

  const done = page >= pages
  if (done) await finishImport(client)
  return { page, pages, done, messages: records.length }
}

async function finishImport(client: EvolutionClient): Promise<void> {
  const { instance } = client
  const contacts = (await client.findContacts()).filter((contact) => contact.remoteJid && contact.pushName?.trim())
  if (contacts.length > 0) {
    await WaConversationModel.bulkWrite(
      contacts.map((contact) => ({
        updateOne: {
          filter: { instance, jids: cleanJid(contact.remoteJid as string), pushName: "" },
          update: { $set: { pushName: (contact.pushName as string).trim() } },
        },
      })),
      { ordered: false }
    )
  }

  // Take over what is still unread on the phone, but only messages nobody has answered since.
  for (const chat of (await client.findChats()).filter((item) => (item.unreadCount ?? 0) > 0)) {
    const conversation = await WaConversationModel.findOne({ instance, jids: cleanJid(chat.remoteJid) }).select("_id").lean()
    if (!conversation) continue
    const answered = await WaMessageModel.findOne({ conversation: conversation._id, direction: "out" })
      .sort({ sentAt: -1 })
      .select("sentAt")
      .lean()
    const unread = await WaMessageModel.find({
      conversation: conversation._id,
      direction: "in",
      "readBy.0": { $exists: false },
      ...(answered ? { sentAt: { $gt: answered.sentAt } } : {}),
    })
      .sort({ sentAt: -1 })
      .limit(Math.min(chat.unreadCount ?? 0, 99))
      .select("_id")
      .lean()
    if (unread.length === 0) continue
    await WaMessageModel.updateMany({ _id: { $in: unread.map((item) => item._id) } }, { $set: { unread: true } })
    await recountUnread([conversation._id])
  }

  await WaSyncModel.updateOne(
    { _id: instance },
    { $set: { importedAt: new Date(), importedMessages: await WaMessageModel.countDocuments({ instance, direction: { $ne: "note" } }) } }
  )
  await publishChange({ conversationIds: [] })
}
