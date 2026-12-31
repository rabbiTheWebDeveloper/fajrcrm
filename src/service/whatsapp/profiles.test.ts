import { beforeEach, describe, expect, it, vi, type MockInstance } from "vitest"

import { WaConversationModel } from "@/model/wa-conversation-model"
import { WaSyncModel } from "@/model/wa-sync-model"
import { setupTestDatabase } from "@/test/database"

import { EvolutionClient } from "./evolution"
import { applyContact, loadPhoto, photoPath, readPhotoLink, refreshPhoto, refreshProfiles, syncContacts } from "./profiles"

setupTestDatabase()

const DAY = 86_400_000
const link = (name: string, days = 5) =>
  `https://pps.whatsapp.net/v/${name}.jpg?oh=x&oe=${Math.floor((Date.now() + days * DAY) / 1000).toString(16)}`
const client = new EvolutionClient("sales", "key")
const jid = (n: number) => `880170000000${n}@s.whatsapp.net`
const add = (n: number, over: object = {}) =>
  WaConversationModel.create({ instance: "sales", jid: jid(n), jids: [jid(n)], phone: jid(n).split("@")[0], lastMessageAt: new Date(n * 1000), ...over })
const stored = async (n: number) => {
  const doc = await WaConversationModel.findOne({ jid: jid(n) }).lean()
  if (!doc) throw new Error("missing")
  return doc
}
const jpeg = () => new Response("jpg", { headers: { "content-type": "image/jpeg" } })

let ask: MockInstance<EvolutionClient["getPhotoUrl"]>
let contacts: MockInstance<EvolutionClient["findContacts"]>

beforeEach(async () => {
  vi.restoreAllMocks()
  vi.stubEnv("EVOLUTION_INSTANCE", "sales")
  vi.stubEnv("EVOLUTION_API_KEY", "key")
  await WaSyncModel.create({ _id: "sales", label: "Sales", state: "open" })
  ask = vi.spyOn(EvolutionClient.prototype, "getPhotoUrl").mockResolvedValue(null)
  contacts = vi.spyOn(EvolutionClient.prototype, "findContacts").mockResolvedValue([])
})

describe("photo links", () => {
  it("only accepts WhatsApp's own server, and links that still work", () => {
    expect(readPhotoLink(link("a"))?.photoUrl).toBe(link("a"))
    for (const bad of [link("a", -1), "http://pps.whatsapp.net/a.jpg", "https://pps.whatsapp.net.evil.com/a", "https://localhost/a", "https://pps.whatsapp.net:8080/a", "x", "", null]) {
      expect(readPhotoLink(bad)).toBeNull()
    }
  })

  it("asks again before the link runs out", () => {
    expect(readPhotoLink(link("a", 2))?.photoNextAt.getTime()).toBeLessThan(Date.now() + 2 * DAY)
    expect(readPhotoLink(link("a", 60))?.photoNextAt.getTime()).toBeLessThanOrEqual(Date.now() + 7 * DAY)
  })

  it("keeps its address while the photo is the same, so browsers don't load it again", async () => {
    const { _id } = await add(1)
    expect(photoPath({ _id, photoUrl: link("a", 2) })).toBe(photoPath({ _id, photoUrl: link("a", 9) }))
    expect(photoPath({ _id, photoUrl: link("a") })).not.toBe(photoPath({ _id, photoUrl: link("b") }))
    expect(photoPath({ _id, photoUrl: "" })).toBeNull()
  })
})

describe("names and photos from the contact list", () => {
  it("fills what is missing, and never takes a number for a name", async () => {
    await add(1)
    await add(2, { pushName: "Karim", photoUrl: link("mine"), photoNextAt: new Date(Date.now() + DAY) })
    await add(3, { pushName: "8801700000003" })
    contacts.mockResolvedValue([
      { remoteJid: jid(1), pushName: "Selina", profilePicUrl: link("selina") },
      { remoteJid: jid(2), pushName: "Other", profilePicUrl: link("other") },
      { remoteJid: jid(3), pushName: "8801700000003", profilePicUrl: link("old", -3) },
    ])
    expect(await syncContacts(client)).toBe(2)
    expect(await stored(1)).toMatchObject({ pushName: "Selina", photoUrl: link("selina") })
    expect(await stored(2)).toMatchObject({ pushName: "Karim", photoUrl: link("mine") })
    expect(await stored(3)).toMatchObject({ pushName: "", photoUrl: "", photoNextAt: null })
  })

  it("takes a photo WhatsApp reports as changed", async () => {
    await add(1, { pushName: "Karim", photoUrl: link("old"), photoNextAt: new Date(Date.now() + DAY) })
    expect(await applyContact("sales", { remoteJid: jid(1), profilePicUrl: link("new") })).not.toBeNull()
    expect(await stored(1)).toMatchObject({ pushName: "Karim", photoUrl: link("new") })
    expect(await applyContact("sales", { remoteJid: jid(1), profilePicUrl: null })).toBeNull()
    expect(await applyContact("sales", { remoteJid: jid(9), profilePicUrl: link("new") })).toBeNull()
  })
})

describe("asking WhatsApp", () => {
  it("goes a few at a time, latest chats first, and does not ask twice", async () => {
    for (const n of [1, 2, 3]) await add(n)
    await refreshProfiles(client, 2)
    expect(ask.mock.calls.flat()).toEqual([jid(3), jid(2)])
    await refreshProfiles(client, 2)
    await refreshProfiles(client, 2)
    expect(ask.mock.calls.flat()).toEqual([jid(3), jid(2), jid(1)])
    expect(contacts).toHaveBeenCalledTimes(1)
  })

  it("asks once for a chat several people open at the same time", async () => {
    ask.mockResolvedValue(link("a"))
    const chat = await add(1)
    await Promise.all([refreshPhoto(chat), refreshPhoto(chat), refreshPhoto(chat)])
    expect(ask).toHaveBeenCalledTimes(1)
    expect((await stored(1)).photoUrl).toBe(link("a"))
  })

  it("leaves photos alone while the number is disconnected", async () => {
    await WaSyncModel.updateOne({}, { $set: { state: "close" } })
    await refreshPhoto(await add(1))
    expect(ask).not.toHaveBeenCalled()
    expect((await stored(1)).photoNextAt).toBeNull()
  })

  it("replaces a link that stopped working early", async () => {
    await add(1, { photoUrl: link("gone"), photoNextAt: new Date(Date.now() + DAY) })
    ask.mockResolvedValue(link("fresh"))
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => (String(url).includes("gone") ? new Response("", { status: 403 }) : jpeg()))
    expect((await loadPhoto(await stored(1)))?.type).toBe("image/jpeg")
    expect((await stored(1)).photoUrl).toBe(link("fresh"))
  })

  it("does not pass on anything but an image", async () => {
    await add(1, { photoUrl: link("a") })
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("<script>", { headers: { "content-type": "text/html" } }))
    expect(await loadPhoto(await stored(1))).toBeNull()
  })
})
