import bcrypt from "bcryptjs"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { CrmActivityModel } from "@/model/crm-activity-model"
import { CrmResetCodeModel } from "@/model/crm-reset-code-model"
import { CrmSessionModel } from "@/model/crm-session-model"
import { RateLimitModel } from "@/model/rate-limit-model"
import { UserModel } from "@/model/user-model"
import { setupTestDatabase } from "@/test/database"

import { requestResetCode, resetPassword } from "./actions"

const sendMail = vi.hoisted(() => vi.fn())
const later = vi.hoisted(() => [] as (() => unknown)[])
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }))
vi.mock("next/server", () => ({ after: (task: () => unknown) => void later.push(task) }))
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: vi.fn() }), headers: async () => new Headers() }))
vi.mock("next/cache", () => ({ io: async () => {} }))
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect ${path}`)
  },
}))

setupTestDatabase()

const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(values)) data.set(name, value)
  return data
}
const finish = async () => {
  for (const task of later.splice(0)) await task()
}
const ask = async (email: string) => {
  const state = await requestResetCode({}, form({ email }))
  await finish()
  return state
}
const askAgainLater = async (email: string) => {
  await RateLimitModel.deleteMany({ key: /crm-reset-wait/ })
  return ask(email)
}
const mailedCode = () => String(sendMail.mock.lastCall?.[0].text).match(/^\d{6}$/m)?.[0] ?? ""
const reset = (code: string, email = "nadia@example.com", newPassword = "brand-new-pass") => resetPassword({}, form({ email, code, newPassword }))
const other = (code: string) => (code === "000000" ? "111111" : "000000")
const password = async () => (await UserModel.findOne({ email: "nadia@example.com" }).lean())?.password as string

beforeEach(async () => {
  later.length = 0
  sendMail.mockReset().mockResolvedValue({})
  vi.stubEnv("GMAIL_USER", "crm@example.com")
  vi.stubEnv("GMAIL_APP_PASSWORD", "test")
  const user = await UserModel.create({ fullName: "Nadia <b>", email: "nadia@example.com", password: await bcrypt.hash("old-password", 4), role: "agent" })
  await UserModel.create({ fullName: "Gone", email: "gone@example.com", password: "x", role: "agent", isActive: false })
  await CrmSessionModel.create({ tokenHash: "old", user: user._id, expiresAt: new Date(Date.now() + 60_000) })
})

describe("asking for a code", () => {
  it("mails it to the account, and stores only a hash", async () => {
    expect(await ask(" Nadia@Example.com ")).toMatchObject({ sentTo: "nadia@example.com" })
    const mail = sendMail.mock.lastCall?.[0]
    expect(mail.to).toBe("nadia@example.com")
    expect(mail.html).not.toContain("<b>")
    expect(mailedCode()).toMatch(/^\d{6}$/)
    expect(JSON.stringify(await CrmResetCodeModel.find().lean())).not.toContain(mailedCode())
  })

  it("answers the same for an unknown or switched-off account, but mails nothing", async () => {
    const shape = async (email: string) => Object.keys(await ask(email))
    expect(await shape("nobody@example.com")).toEqual(await shape("nadia@example.com"))
    sendMail.mockClear()
    expect(await ask("gone@example.com")).toMatchObject({ sentTo: "gone@example.com" })
    expect(sendMail).not.toHaveBeenCalled()
  })

  it("waits a minute between codes and allows five an hour", async () => {
    const first = await ask("nadia@example.com")
    const again = await requestResetCode(first, form({ email: "nadia@example.com" }))
    expect(again.error).toMatch(/less than a minute ago/)
    expect(again).toMatchObject({ sentTo: first.sentTo, sentAt: first.sentAt })
    for (let count = 2; count <= 5; count++) expect((await askAgainLater("nadia@example.com")).error).toBeUndefined()
    expect((await askAgainLater("nadia@example.com")).error).toMatch(/Too many codes/)
    expect(sendMail).toHaveBeenCalledTimes(5)
  })

  it("says so when email is not set up", async () => {
    vi.stubEnv("GMAIL_APP_PASSWORD", "")
    expect((await ask("nadia@example.com")).error).toMatch(/can't send email/)
  })
})

describe("using the code", () => {
  it("sets the password, ends old sessions, signs in, and tells the owner", async () => {
    await ask("nadia@example.com")
    const code = mailedCode()
    await expect(reset(`${code.slice(0, 3)} ${code.slice(3)}`)).rejects.toThrow("redirect /inbox")
    expect(await bcrypt.compare("brand-new-pass", await password())).toBe(true)
    const sessions = await CrmSessionModel.find().lean()
    expect(sessions).toHaveLength(1)
    expect(sessions[0].tokenHash).not.toBe("old")
    expect(await CrmActivityModel.countDocuments({ type: "auth.reset" })).toBe(1)
    await finish()
    expect(sendMail.mock.lastCall?.[0].subject).toMatch(/was changed/)

    expect((await reset(code)).fields?.code).toMatch(/wrong or no longer works/)
  })

  it("a short password does not cost a try", async () => {
    await ask("nadia@example.com")
    for (let count = 0; count < 6; count++) expect((await reset(mailedCode(), undefined, "short")).fields?.newPassword).toBeTruthy()
    await expect(reset(mailedCode())).rejects.toThrow("redirect")
  })

  it("stops after five wrong tries, even with the right code", async () => {
    await ask("nadia@example.com")
    const code = mailedCode()
    await Promise.all(Array.from({ length: 5 }, () => reset(other(code))))
    expect((await reset(code)).fields?.code).toBeTruthy()
    expect(await bcrypt.compare("old-password", await password())).toBe(true)

    await askAgainLater("nadia@example.com")
    await expect(reset(mailedCode())).rejects.toThrow("redirect")
  })

  it("refuses an old, expired or someone else's code", async () => {
    await ask("nadia@example.com")
    const first = mailedCode()
    expect((await reset(first, "gone@example.com")).fields?.code).toBeTruthy()
    expect((await reset(first, "nobody@example.com")).fields?.code).toBeTruthy()
    await askAgainLater("nadia@example.com")
    if (first !== mailedCode()) expect((await reset(first)).fields?.code).toBeTruthy()
    await CrmResetCodeModel.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } })
    expect((await reset(mailedCode())).fields?.code).toBeTruthy()
  })

  it("works once when sent twice at the same moment", async () => {
    await ask("nadia@example.com")
    const results = await Promise.allSettled([reset(mailedCode()), reset(mailedCode())])
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1)
  })
})
