import bcrypt from "bcryptjs"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { InboxCategory } from "@/config/crm"
import { getCurrentUser } from "@/lib/session"
import { CrmActivityModel } from "@/model/crm-activity-model"
import { CrmSessionModel } from "@/model/crm-session-model"
import { UserModel } from "@/model/user-model"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { setupTestDatabase } from "@/test/database"

import { addMember, deleteMember, resetMemberPassword, setMemberActive, signOutMember, updateMember } from "./actions"

let cookie = ""
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: cookie }) }), headers: async () => new Headers() }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), io: async () => {} }))
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect ${path}`)
  },
}))

setupTestDatabase()

const { createHash } = await import("node:crypto")
const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(values)) data.set(name, value)
  return data
}

async function person(name: string, role: string): Promise<string> {
  const user = await UserModel.create({ fullName: name, email: `${name}@example.com`, password: "x", role })
  await CrmSessionModel.create({
    tokenHash: createHash("sha256").update(name).digest("hex"),
    user: user._id,
    expiresAt: new Date(Date.now() + 60_000),
  })
  return String(user._id)
}

let root: string
let nadia: string
const details = { name: "Nadia Islam", email: "nadia@example.com", phone: "01712 345678", role: "agent", inboxes: "after-sales" }

beforeEach(async () => {
  root = await person("root", "super-admin")
  await person("boss", "admin")
  nadia = await person("nadia", "agent")
  cookie = "root"
})

describe("who may manage users", () => {
  it("nobody but a super admin, whatever is called", async () => {
    for (const who of ["boss", "nadia", "stranger"]) {
      cookie = who
      const calls = [
        () => addMember({}, form({ ...details, email: "new@example.com", password: "long-enough-1" })),
        () => updateMember({}, form({ ...details, userId: nadia, role: "super-admin" })),
        () => resetMemberPassword({}, form({ userId: root, password: "long-enough-1" })),
        () => setMemberActive(root, false),
        () => signOutMember(root),
        () => deleteMember(root),
      ]
      for (const call of calls) await expect(call()).rejects.toThrow("redirect")
    }
    expect(await UserModel.countDocuments()).toBe(3)
    expect(await UserModel.findById(root).lean()).toMatchObject({ isActive: true, password: "x" })
    expect(await UserModel.findById(nadia).lean()).toMatchObject({ role: "agent" })
  })
})

describe("managing users", () => {
  it("adds one with a hashed password", async () => {
    expect(await addMember({}, form({ ...details, email: "New@Example.com", password: "long-enough-1" }))).toEqual({ done: true })
    const user = await UserModel.findOne({ email: "new@example.com" }).lean()
    expect(user).toMatchObject({ fullName: "Nadia Islam", phone: "01712 345678", role: "agent" })
    expect(await bcrypt.compare("long-enough-1", user.password)).toBe(true)
  })

  it("edits details and role, and renames them on their chats", async () => {
    await WaConversationModel.create({ instance: "a", jid: "1", jids: ["1"], assignedTo: { user: nadia, name: "nadia" } })
    expect(await updateMember({}, form({ ...details, userId: nadia, role: "admin" }))).toEqual({ done: true })
    expect(await UserModel.findById(nadia).lean()).toMatchObject({ fullName: "Nadia Islam", role: "admin" })
    expect((await WaConversationModel.findOne().lean())?.assignedTo?.name).toBe("Nadia Islam")
    expect(await updateMember({}, form({ ...details, userId: nadia, email: "boss@example.com" }))).toMatchObject({
      fields: { email: "Another user already has this email." },
    })
  })

  it("sets a new password and ends every session of that person", async () => {
    expect(await resetMemberPassword({}, form({ userId: nadia, password: "brand-new-pass" }))).toEqual({ done: true })
    expect(await bcrypt.compare("brand-new-pass", (await UserModel.findById(nadia).lean()).password)).toBe(true)
    expect(await CrmSessionModel.countDocuments({ user: nadia })).toBe(0)
  })

  it("deletes the account, frees the chats and keeps the history", async () => {
    await WaConversationModel.create({ instance: "a", jid: "1", jids: ["1"], assignedTo: { user: nadia, name: "nadia" } })
    await CrmActivityModel.create({ type: "auth.login", user: nadia, userName: "nadia" })
    expect(await deleteMember(nadia)).toEqual({ ok: true })
    expect(await UserModel.findById(nadia)).toBeNull()
    expect(await CrmSessionModel.countDocuments({ user: nadia })).toBe(0)
    expect((await WaConversationModel.findOne().lean())?.assignedTo).toBeNull()
    expect(await CrmActivityModel.countDocuments({ userName: "nadia" })).toBe(1)
  })
})

describe("never locks everyone out", () => {
  it("protects the own account and the last super admin", async () => {
    expect(await deleteMember(root)).toMatchObject({ ok: false })
    expect(await setMemberActive(root, false)).toMatchObject({ ok: false })
    // The own role can't be changed, even by a made-up request.
    await updateMember({}, form({ name: "Root", email: "root@example.com", phone: "", userId: root, role: "agent" }))
    expect(await UserModel.findById(root).lean()).toMatchObject({ role: "super-admin", isActive: true })
  })
})

describe("inboxes of an agent", () => {
  it("asks for at least one, for agents only", async () => {
    const values = { ...details, inboxes: "", email: "new@example.com", password: "long-enough-1" }
    expect(await addMember({}, form(values))).toMatchObject({ fields: { inboxes: "Pick at least one inbox." } })
    expect(await addMember({}, form({ ...values, role: "admin" }))).toEqual({ done: true })
  })

  it("applies at once, is logged, and frees chats they can no longer open", async () => {
    const chat = (jid: string, category: InboxCategory | null) =>
      WaConversationModel.create({ instance: "a", jid, jids: [jid], category, assignedTo: { user: nadia, name: "nadia" } })
    await Promise.all([chat("1", "after-sales"), chat("2", "new-sales"), chat("3", null)])
    cookie = "nadia"
    expect((await getCurrentUser())?.inboxes).toHaveLength(4)
    cookie = "root"
    expect(await updateMember({}, form({ ...details, userId: nadia }))).toEqual({ done: true })
    cookie = "nadia"
    expect((await getCurrentUser())?.inboxes).toEqual(["after-sales"])
    expect((await WaConversationModel.find({ assignedTo: { $ne: null } }).lean()).map((item) => item.jid)).toEqual(["1"])
    expect(await CrmActivityModel.findOne({ type: "team.updated" }).lean()).toMatchObject({ detail: "Nadia Islam's inboxes to After sales" })
  })
})
