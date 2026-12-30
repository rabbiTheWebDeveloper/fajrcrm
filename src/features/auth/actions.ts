"use server"

import { createHash, timingSafeEqual } from "node:crypto"

import bcrypt from "bcryptjs"
import { redirect } from "next/navigation"
import { z } from "zod"

import { clearAttempts, takeAttempt } from "@/lib/rate-limit"
import {
  createSession,
  destroySession,
  destroyUserSessions,
  getClientIp,
  getCurrentUser,
  hasSuperAdmin,
  requireAdmin,
  requireUser,
} from "@/lib/session"
import { UserModel } from "@/model/user-model"
import { logActivity } from "@/service/activity"
import { dbConnect } from "@/service/mongo"

import { newPasswordSchema } from "@/lib/password"
import { hasUsers } from "./queries"

export type FormState = {
  error?: string
  fields?: Record<string, string | undefined>
  /** Sent back so nothing has to be typed twice. Never contains passwords. */
  values?: Record<string, string>
  done?: boolean
}

const MINUTE = 60_000
// Compared against when the email is unknown, so both cases take equally long.
const DUMMY_HASH = "$2b$12$.VdsDPzpSWeMqQ/BeWfiKur8cR4OMqRg6aIdepHtLgXa7LGJ2EH3K"

const field = (form: FormData, name: string) => {
  const value = form.get(name)
  return typeof value === "string" ? value : ""
}

/** Only paths inside the CRM, so a crafted link can't send someone elsewhere after signing in. */
const safePath = (path: string) => (/^\/(?![/\\])[^\\\s]*$/.test(path) ? path : "/inbox")

export async function signIn(_previous: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email").trim().toLowerCase()
  const password = field(form, "password")
  const values = { email }
  if (!email || !password) {
    return {
      values,
      fields: { email: email ? undefined : "Enter your email.", password: password ? undefined : "Enter your password." },
    }
  }

  const ip = await getClientIp()
  const emailKey = `crm-login:${createHash("sha256").update(email).digest("hex")}`
  const allowed = (await takeAttempt(emailKey, 8, 15 * MINUTE)) && (await takeAttempt(`crm-login-ip:${ip}`, 40, 15 * MINUTE))
  if (!allowed) return { values, error: "Too many attempts. Wait 15 minutes, then try again." }

  await dbConnect()
  const user = await UserModel.findOne({ email }).select("fullName password isActive").lean()
  const matches = await bcrypt.compare(password, user?.password ?? DUMMY_HASH)
  if (!user || !matches) return { values, error: "The email or password is wrong." }
  if (!user.isActive) return { values, error: "This account is switched off. Ask an admin to turn it on again." }

  await clearAttempts(emailKey)
  await createSession(String(user._id))
  await UserModel.updateOne({ _id: user._id }, { $set: { lastLogin: new Date() } })
  await logActivity({ type: "auth.login", user: { id: String(user._id), name: user.fullName } })
  redirect(safePath(field(form, "from")))
}

export async function signOut(): Promise<void> {
  const user = await getCurrentUser()
  if (user) await logActivity({ type: "auth.logout", user })
  await destroySession()
  redirect("/login")
}

const setupSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name.").max(80),
  email: z.email("Enter an email like name@example.com."),
  password: newPasswordSchema,
})

/** Null when the key is right, otherwise what to tell the person. */
function checkSetupKey(given: string): { error?: string; key?: string } | null {
  const secret = process.env.SUPER_PASSWORD
  if (!secret) return { error: "Add SUPER_PASSWORD to .env on the server, then reload this page." }
  const digest = (value: string) => createHash("sha256").update(value).digest()
  return timingSafeEqual(digest(secret), digest(given)) ? null : { key: "This is not the SUPER_PASSWORD from .env." }
}

/** Creates the first super admin. Works only while there are no users, and only with the key from the server's .env. */
export async function createFirstAdmin(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { name: field(form, "name"), email: field(form, "email") }
  if (await hasUsers()) redirect("/login")
  if (!(await takeAttempt(`crm-setup:${await getClientIp()}`, 10, 15 * MINUTE))) {
    return { values, error: "Too many attempts. Wait 15 minutes, then try again." }
  }

  const parsed = setupSchema.safeParse({ ...values, password: field(form, "password") })
  const fields: Record<string, string | undefined> = {}
  if (!parsed.success) for (const issue of parsed.error.issues) fields[String(issue.path[0])] ??= issue.message

  const problem = checkSetupKey(field(form, "setupKey"))
  if (problem?.error) return { values, error: problem.error }
  if (problem?.key) fields.setupKey = problem.key
  if (!parsed.success || fields.setupKey) return { values, fields }

  const user = await UserModel.create({
    fullName: parsed.data.name,
    email: parsed.data.email,
    password: await bcrypt.hash(parsed.data.password, 12),
    role: "super-admin",
    designation: "Super admin",
  })
  await createSession(String(user._id))
  await logActivity({ type: "auth.login", user: { id: String(user._id), name: parsed.data.name } })
  redirect("/super-admin/whatsapp")
}

/** Makes the signed-in admin the super admin. Only while there is none, and only with the key from .env. */
export async function claimSuperAdmin(_previous: FormState, form: FormData): Promise<FormState> {
  const admin = await requireAdmin()
  if (await hasSuperAdmin()) redirect("/super-admin")
  if (!(await takeAttempt(`crm-setup:${await getClientIp()}`, 10, 15 * MINUTE))) {
    return { error: "Too many attempts. Wait 15 minutes, then try again." }
  }
  const problem = checkSetupKey(field(form, "setupKey"))
  if (problem) return { error: problem.error, fields: { setupKey: problem.key } }

  await UserModel.updateOne({ _id: admin.id }, { $set: { role: "super-admin", designation: "Super admin" } })
  await logActivity({ type: "team.updated", user: admin, detail: "their own role to Super admin" })
  redirect("/super-admin")
}

export async function changeOwnPassword(_previous: FormState, form: FormData): Promise<FormState> {
  const current = await requireUser()
  if (!(await takeAttempt(`crm-password:${current.id}`, 8, 15 * MINUTE))) {
    return { error: "Too many attempts. Wait 15 minutes, then try again." }
  }
  const next = newPasswordSchema.safeParse(field(form, "newPassword"))
  const user = await UserModel.findById(current.id).select("password").lean()
  const matches = await bcrypt.compare(field(form, "currentPassword"), user?.password ?? DUMMY_HASH)
  if (!matches || !next.success) {
    return {
      fields: {
        currentPassword: matches ? undefined : "This is not your current password.",
        newPassword: next.success ? undefined : next.error.issues[0].message,
      },
    }
  }
  await UserModel.updateOne({ _id: current.id }, { $set: { password: await bcrypt.hash(next.data, 12) } })
  await destroyUserSessions(current.id, { keepCurrent: true })
  await logActivity({ type: "team.password", user: current, detail: "their own account" })
  return { done: true }
}
