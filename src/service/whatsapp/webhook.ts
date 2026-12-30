import "server-only"

import type { Types } from "mongoose"

import { publishChange } from "@/lib/realtime"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { WaSyncModel } from "@/model/wa-sync-model"

import { applyDelete, applyEdit, applyReadElsewhere, applyStatus, ingestMessages } from "./ingest"
import { clientFor, findNumber } from "./numbers"
import { cleanJid, isPhoneJid, parseStatus, type RawContact, type RawKey, type RawMessage } from "./parse"

export type WebhookPayload = { event?: string; instance?: string; data?: unknown }

const asList = <T>(data: unknown): T[] => (Array.isArray(data) ? data : data ? [data] : []) as T[]

/**
 * Live messages from hidden numbers arrive with the phone number only. The stored record still has the hidden
 * address as well, which tells us an older chat under that address is the same person.
 */
async function linkHiddenAddress(instance: string, message: RawMessage): Promise<string[]> {
  const jid = message.key?.remoteJid && cleanJid(message.key.remoteJid)
  if (!jid || !isPhoneJid(jid) || !message.key?.id) return []

  const due = await WaConversationModel.findOneAndUpdate(
    { instance, jids: jid, lidCheckedAt: null },
    { $set: { lidCheckedAt: new Date() } }
  ).lean()
  if (!due || due.jids.some((item) => item.endsWith("@lid"))) return []

  const { records } = await (await clientFor(instance)).findMessages({ page: 1, limit: 1, keyId: message.key.id })
  return records[0]?.key?.remoteJidAlt ? ingestMessages(records, { instance, live: true }) : []
}

/**
 * Handles one webhook call. Safe to repeat: Evolution retries when we don't answer in time.
 * Returns false for numbers that are not in the CRM.
 */
export async function handleWebhook({ event = "", instance = "", data }: WebhookPayload): Promise<boolean> {
  if (!(await findNumber(instance))) return false
  const name = event.toLowerCase().replace(/_/g, ".")
  const changed: (Types.ObjectId | string | null)[] = []
  let connection = false

  await WaSyncModel.updateOne({ _id: instance }, { $set: { lastWebhookAt: new Date() } })

  switch (name) {
    case "messages.upsert":
    case "send.message": {
      const messages = asList<RawMessage>(data)
      changed.push(...(await ingestMessages(messages, { instance, live: true })))
      for (const message of messages) {
        // Only an improvement: the message itself is already stored.
        changed.push(...(await linkHiddenAddress(instance, message).catch(() => [])))
      }
      break
    }

    case "messages.update":
      for (const update of asList<{ keyId?: string; fromMe?: boolean; status?: string }>(data)) {
        const status = parseStatus(update.status)
        if (!update.keyId || !status) continue
        if (update.fromMe) changed.push(await applyStatus(instance, update.keyId, status))
        else if (status === "read" || status === "played") changed.push(await applyReadElsewhere(instance, update.keyId))
      }
      break

    case "messages.edited":
      for (const edit of asList<{ key?: RawKey; type?: number | string; editedMessage?: Record<string, unknown> }>(data)) {
        if (!edit.key?.id) continue
        if (edit.editedMessage) changed.push(await applyEdit(instance, edit.key.id, edit.editedMessage))
        else if (edit.type === 0 || edit.type === "REVOKE") changed.push(await applyDelete(instance, edit.key.id))
      }
      break

    case "messages.delete":
      for (const item of asList<{ id?: string; key?: RawKey }>(data)) {
        const id = item.key?.id ?? item.id
        if (id) changed.push(await applyDelete(instance, id))
      }
      break

    case "contacts.update":
      for (const contact of asList<RawContact>(data)) {
        if (!contact.remoteJid || !contact.pushName) continue
        const updated = await WaConversationModel.findOneAndUpdate(
          { instance, jids: cleanJid(contact.remoteJid), pushName: "" },
          { $set: { pushName: contact.pushName.trim() } }
        ).lean()
        changed.push(updated?._id ?? null)
      }
      break

    case "connection.update": {
      const state = (data as { state?: string } | undefined)?.state
      if (state === "open" || state === "connecting" || state === "close") {
        await WaSyncModel.updateOne({ _id: instance }, { $set: { state, stateAt: new Date() } })
        connection = true
      }
      break
    }
  }

  const conversationIds = [...new Set(changed.filter((id) => id !== null).map(String))]
  if (conversationIds.length > 0 || connection) await publishChange({ conversationIds, connection })
  return true
}
