import { beforeEach, describe, expect, it, vi } from "vitest"

import { seal, unseal } from "@/lib/secret-box"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { WaMessageModel } from "@/model/wa-message-model"
import { WaSyncModel } from "@/model/wa-sync-model"
import { setupTestDatabase } from "@/test/database"

import { clientFor, listNumbers, migrateNumbers } from "./numbers"
import { handleWebhook } from "./webhook"

setupTestDatabase()

beforeEach(() => {
  vi.stubEnv("EVOLUTION_WEBHOOK_SECRET", "test-secret")
  vi.stubEnv("EVOLUTION_INSTANCE", "CRM")
  vi.stubEnv("EVOLUTION_API_KEY", "env-key")
})

const PHONE = "8801700000001@s.whatsapp.net"

describe("moving from one number to several", () => {
  it("gives old chats and messages to the number from .env, keeps its settings, and swaps the indexes", async () => {
    await WaSyncModel.collection.insertOne({ _id: "CRM", sendReadReceipts: false, state: "open" } as never)
    const { insertedId } = await WaConversationModel.collection.insertOne({ jid: PHONE, jids: [PHONE], name: "Karim" } as never)
    await WaMessageModel.collection.insertOne({ conversation: insertedId, keyId: "k1", direction: "in", type: "text" } as never)
    await WaConversationModel.collection.createIndex({ jids: 1 }, { unique: true })
    await WaMessageModel.collection.createIndex({ keyId: 1 }, { unique: true, partialFilterExpression: { keyId: { $type: "string" } } })

    await migrateNumbers()
    await migrateNumbers()

    expect(await WaConversationModel.findOne().lean()).toMatchObject({ instance: "CRM", name: "Karim" })
    expect(await WaMessageModel.findOne().lean()).toMatchObject({ instance: "CRM", keyId: "k1" })
    expect(await WaSyncModel.find().lean()).toMatchObject([{ _id: "CRM", label: "CRM", sendReadReceipts: false, state: "open" }])
    const names = async (model: { collection: { indexes: () => Promise<{ name?: string }[]> } }) => (await model.collection.indexes()).map((index) => index.name)
    expect(await names(WaConversationModel)).toContain("instance_1_jids_1")
    expect(await names(WaConversationModel)).not.toContain("jids_1")
    expect(await names(WaMessageModel)).toContain("instance_1_keyId_1")
    expect(await names(WaMessageModel)).not.toContain("keyId_1")
  })

  it("does not bring back the number from .env after it was removed", async () => {
    await migrateNumbers()
    await WaSyncModel.updateOne({ _id: "CRM" }, { $set: { removedAt: new Date() } })
    await migrateNumbers()
    expect(await listNumbers()).toEqual([])
  })
})

describe("tokens", () => {
  it("are stored encrypted, and unreadable with another secret", () => {
    const sealed = seal("instance-token")
    expect(sealed).not.toContain("instance-token")
    expect(unseal(sealed)).toBe("instance-token")
    vi.stubEnv("EVOLUTION_WEBHOOK_SECRET", "another")
    expect(unseal(sealed)).toBeNull()
  })

  it("are used for their own number only", async () => {
    const seen: string[] = []
    vi.stubEnv("EVOLUTION_API_URL", "http://evolution.test")
    vi.stubGlobal("fetch", async (url: string, init: { headers: { apikey: string } }) => {
      seen.push(`${new URL(url).pathname} ${init.headers.apikey}`)
      return Response.json({ instance: { state: "open" } })
    })
    await WaSyncModel.create({ _id: "CRM", label: "Main" }, { _id: "my sales", label: "Sales", token: seal("sales-token") })
    await (await clientFor("CRM")).getState()
    await (await clientFor("my sales")).getState()
    vi.unstubAllGlobals()
    expect(seen).toEqual(["/instance/connectionState/CRM env-key", "/instance/connectionState/my%20sales sales-token"])
  })
})

describe("webhook calls", () => {
  const call = (instance: string) =>
    handleWebhook({
      event: "messages.upsert",
      instance,
      data: { key: { id: "1", fromMe: false, remoteJid: PHONE, remoteJidAlt: "1@lid" }, message: { conversation: "Hi" }, messageTimestamp: 1_800_000_000 },
    })

  it("are stored under their number, and ignored for unknown or removed ones", async () => {
    await WaSyncModel.create(
      { _id: "sales", label: "Sales", token: seal("t") },
      { _id: "old", label: "Old", token: seal("t"), removedAt: new Date() }
    )
    expect(await call("sales")).toBe(true)
    expect(await call("old")).toBe(false)
    expect(await call("stranger")).toBe(false)
    expect(await call("")).toBe(false)
    expect((await WaConversationModel.find().lean()).map((chat) => chat.instance)).toEqual(["sales"])
  })
})
