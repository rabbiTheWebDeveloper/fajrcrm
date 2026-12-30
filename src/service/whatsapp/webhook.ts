import "server-only"

import type { Types } from "mongoose"

import { publishChange } from "@/lib/realtime"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { WaSyncModel } from "@/model/wa-sync-model"
import { dbConnect } from "@/service/mongo"

import { evolution, getInstanceName } from "./evolution"
import { applyDelete, applyEdit, applyReadElsewhere, applyStatus, ingestMessages } from "./ingest"
import { cleanJid, isPhoneJid, parseStatus, type RawContact, type RawKey, type RawMessage } from "./parse"

export type WebhookPayload = { event?: string; instance?: string; data?: unknown }

const asList = <T>(data: unknown): T[] => (Array.isArray(data) ? data : data ? [data] : []) as T[]

/**
 * Live messages from hidden numbers arrive with the phone number only. The stored record still has the hidden
 * address as well, which tells us an older chat under that address is the same person.
 */
async function linkHiddenAddress(message: RawMessage): Promise<string[]> {
  const jid = message.key?.remoteJid && cleanJid(message.key.remoteJid)
  if (!jid || !isPhoneJid(jid) || !message.key?.id) return []

  const due = await WaConversationModel.findOneAndUpdate(
    { jids: jid, lidCheckedAt: null },
    { $set: { lidCheckedAt: new Date() } }
  ).lean()
  if (!due || due.jids.some((item) => item.endsWith("@lid"))) return []

  const { records } = await evolution.findMessages({ page: 1, limit: 1, keyId: message.key.id })
  return records[0]?.key?.remoteJidAlt ? ingestMessages(records, { live: true }) : []
}

/** Handles one webhook call. Safe to repeat: Evolution retries when we don't answer in time. */
export async function handleWebhook({ event = "", data }: WebhookPayload): Promise<void> {
  await dbConnect()
  const name = event.toLowerCase().replace(/_/g, ".")
  const changed: (Types.ObjectId | string | null)[] = []
  let connection = false

  await WaSyncModel.updateOne({ _id: getInstanceName() }, { $set: { lastWebhookAt: new Date() } }, { upsert: true })

  switch (name) {
    case "messages.upsert":
    case "send.message": {
      const messages = asList<RawMessage>(data)
      changed.push(...(await ingestMessages(messages, { live: true })))
      for (const message of messages) {
        // Only an improvement: the message itself is already stored.
        changed.push(...(await linkHiddenAddress(message).catch(() => [])))
      }
      break
    }

    case "messages.update":
      for (const update of asList<{ keyId?: string; fromMe?: boolean; status?: string }>(data)) {
        const status = parseStatus(update.status)
        if (!update.keyId || !status) continue
        if (update.fromMe) changed.push(await applyStatus(update.keyId, status))
        else if (status === "read" || status === "played") changed.push(await applyReadElsewhere(update.keyId))
      }
      break

    case "messages.edited":
      for (const edit of asList<{ key?: RawKey; type?: number | string; editedMessage?: Record<string, unknown> }>(data)) {
        if (!edit.key?.id) continue
        if (edit.editedMessage) changed.push(await applyEdit(edit.key.id, edit.editedMessage))
        else if (edit.type === 0 || edit.type === "REVOKE") changed.push(await applyDelete(edit.key.id))
      }
      break

    case "messages.delete":
      for (const item of asList<{ id?: string; key?: RawKey }>(data)) {
        const id = item.key?.id ?? item.id
        if (id) changed.push(await applyDelete(id))
      }
      break

    case "contacts.update":
      for (const contact of asList<RawContact>(data)) {
        if (!contact.remoteJid || !contact.pushName) continue
        const updated = await WaConversationModel.findOneAndUpdate(
          { jids: cleanJid(contact.remoteJid), pushName: "" },
          { $set: { pushName: contact.pushName.trim() } }
        ).lean()
        changed.push(updated?._id ?? null)
      }
      break

    case "connection.update": {
      const state = (data as { state?: string } | undefined)?.state
      if (state === "open" || state === "connecting" || state === "close") {
        await WaSyncModel.updateOne({ _id: getInstanceName() }, { $set: { state, stateAt: new Date() } })
        connection = true
      }
      break
    }
  }

  const conversationIds = [...new Set(changed.filter((id) => id !== null).map(String))]
  if (conversationIds.length > 0 || connection) await publishChange({ conversationIds, connection })
}
