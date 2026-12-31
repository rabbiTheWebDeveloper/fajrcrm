import "server-only"

import { createHash, randomBytes } from "node:crypto"
import { io } from "next/cache"
import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"
import { cache } from "react"

import type { InboxView } from "@/config/crm"
import { resolveInboxes } from "@/lib/inbox-access"
import { SESSION_COOKIE } from "@/lib/session-cookie"
import { CrmSessionModel } from "@/model/crm-session-model"
import { UserModel } from "@/model/user-model"
import { dbConnect } from "@/service/mongo"

const SESSION_DAYS = 14
const TOUCH_AFTER_MS = 5 * 60_000

export type UserRole = "super-admin" | "admin" | "agent"

export type CurrentUser = {
  id: string
  name: string
  email: string
  role: UserRole
  /** Inboxes this person may open. */
  inboxes: InboxView[]
}

/** The ERP user model has many roles. The CRM knows three: anyone else is an agent. */
export function toUserRole(role: unknown): UserRole {
  return role === "super-admin" || role === "admin" ? role : "agent"
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex")

export async function getClientIp(): Promise<string> {
  const list = await headers()
  return (
    list.get("cf-connecting-ip") ?? list.get("x-forwarded-for")?.split(",")[0]?.trim() ?? list.get("x-real-ip") ?? ""
  )
}

export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url")
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000)

  await dbConnect()
  await CrmSessionModel.create({
    tokenHash: hash(token),
    user: userId,
    ip: await getClientIp(),
    userAgent: ((await headers()).get("user-agent") ?? "").slice(0, 300),
    expiresAt,
  })

  const store = await cookies()
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && !process.env.APP_URL?.startsWith("http://"),
    path: "/",
    expires: expiresAt,
  })
}

export async function destroySession(): Promise<void> {
  const store = await cookies()
  const token = store.get(SESSION_COOKIE)?.value
  if (token) {
    await dbConnect()
    await CrmSessionModel.deleteOne({ tokenHash: hash(token) })
  }
  store.delete(SESSION_COOKIE)
}

/** Signs a teammate out everywhere, e.g. after a password reset. `keepCurrent` spares this browser. */
export async function destroyUserSessions(userId: string, { keepCurrent = false } = {}): Promise<void> {
  const token = keepCurrent ? (await cookies()).get(SESSION_COOKIE)?.value : undefined
  await dbConnect()
  await CrmSessionModel.deleteMany({ user: userId, ...(token ? { tokenHash: { $ne: hash(token) } } : {}) })
}

/** Checked against the database on every request, so deactivating someone takes effect at once. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  if (!token) return null

  // Prefetches can read cookies too. Stop them here: the check below depends on the current time.
  await io()
  await dbConnect()
  const session = await CrmSessionModel.findOne({ tokenHash: hash(token), expiresAt: { $gt: new Date() } }).lean()
  if (!session) return null

  const user = await UserModel.findById(session.user).select("fullName email role isActive inboxes").lean()
  if (!user || !user.isActive) return null

  if (Date.now() - (session.lastSeenAt?.getTime() ?? 0) > TOUCH_AFTER_MS) {
    await CrmSessionModel.updateOne({ _id: session._id }, { $set: { lastSeenAt: new Date() } })
  }

  const role = toUserRole(user.role)
  return { id: String(user._id), name: user.fullName, email: user.email, role, inboxes: resolveInboxes(role, user.inboxes) }
})

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser()
  if (!user) redirect("/login")
  return user
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser()
  if (user.role === "agent") redirect("/inbox")
  return user
}

export async function hasSuperAdmin(): Promise<boolean> {
  await dbConnect()
  return (await UserModel.exists({ role: "super-admin", isActive: true })) !== null
}

/** For managing users and WhatsApp numbers. While nobody has the role yet, an admin can take it with the key. */
export async function requireSuperAdmin(): Promise<CurrentUser> {
  const user = await requireUser()
  if (user.role === "super-admin") return user
  redirect(user.role === "admin" && !(await hasSuperAdmin()) ? "/super-admin/claim" : "/inbox")
}
