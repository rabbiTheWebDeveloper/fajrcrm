import "server-only"

import { unseal } from "@/lib/secret-box"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { WaMessageModel } from "@/model/wa-message-model"
import { WaSyncModel, type WaSync } from "@/model/wa-sync-model"
import { dbConnect } from "@/service/mongo"

import { EvolutionClient, EvolutionError } from "./evolution"

/** Raised by MongoDB when the index or the whole collection does not exist. */
const isMissing = (error: unknown) => [26, 27].includes((error as { code?: number })?.code ?? 0)

/**
 * Adds the number from .env, and moves data from when the CRM had only that one: its chats and messages did not
 * say which number they belong to. Safe to run any number of times.
 */
export async function migrateNumbers(): Promise<void> {
  await dbConnect()
  const instance = process.env.EVOLUTION_INSTANCE
  if (instance) {
    await WaSyncModel.updateOne({ _id: instance }, { $setOnInsert: { label: instance } }, { upsert: true, setDefaultsOnInsert: true })
    await WaSyncModel.updateOne({ _id: instance, label: { $in: [null, ""] } }, { $set: { label: instance } })
    await WaConversationModel.updateMany({ instance: { $exists: false } }, { $set: { instance } })
    await WaMessageModel.updateMany({ instance: { $exists: false } }, { $set: { instance } })
  }

  // The new indexes come first, so nothing can be stored twice in between.
  await Promise.all([WaConversationModel.init(), WaMessageModel.init()])
  const ignoreMissing = (error: unknown) => {
    if (!isMissing(error)) throw error
  }
  await WaConversationModel.collection.dropIndex("jids_1").catch(ignoreMissing)
  await WaMessageModel.collection.dropIndex("keyId_1").catch(ignoreMissing)
}

let ready: Promise<void> | undefined

async function prepare(): Promise<void> {
  ready ??= migrateNumbers().catch((error) => {
    ready = undefined
    throw error
  })
  await ready
}

/** Numbers in use, oldest first. */
export async function listNumbers(): Promise<WaSync[]> {
  await prepare()
  return WaSyncModel.find({ removedAt: null }).sort({ addedAt: 1, _id: 1 }).lean<WaSync[]>()
}

export async function findNumber(instance: string): Promise<WaSync | null> {
  await prepare()
  return WaSyncModel.findOne({ _id: instance, removedAt: null }).lean<WaSync>()
}

export async function getNumber(instance: string): Promise<WaSync> {
  const number = await findNumber(instance)
  if (!number) throw new EvolutionError("This WhatsApp number is no longer in the CRM.", "config")
  return number
}

export async function clientFor(instance: string): Promise<EvolutionClient> {
  const number = await getNumber(instance)
  const key = number.token
    ? unseal(number.token)
    : instance === process.env.EVOLUTION_INSTANCE
      ? process.env.EVOLUTION_API_KEY
      : null
  if (!key) {
    throw new EvolutionError(`The token of ${number.label} can't be read. Remove the number and add it again.`, "config")
  }
  return new EvolutionClient(instance, key)
}
