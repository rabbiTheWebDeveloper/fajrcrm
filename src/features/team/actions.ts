"use server"

import bcrypt from "bcryptjs"
import { revalidatePath } from "next/cache"
import { z } from "zod"

import { newPasswordSchema } from "@/lib/password"
import { destroyUserSessions, requireAdmin } from "@/lib/session"
import { UserModel } from "@/model/user-model"
import { logActivity } from "@/service/activity"

import { roleLabels } from "./types"

export type TeamFormState = {
  error?: string
  fields?: Record<string, string | undefined>
  values?: Record<string, string>
  done?: boolean
}

const id = z.string().regex(/^[a-f\d]{24}$/i)
const role = z.enum(["admin", "agent"])
const text = (form: FormData, name: string) => {
  const value = form.get(name)
  return typeof value === "string" ? value : ""
}

const memberSchema = z.object({
  name: z.string().trim().min(2, "Enter the full name.").max(80, "Use at most 80 characters."),
  email: z.email("Enter an email like name@example.com."),
  password: newPasswordSchema,
  role,
})

export async function addMember(_previous: TeamFormState, form: FormData): Promise<TeamFormState> {
  const admin = await requireAdmin()
  const values = { name: text(form, "name"), email: text(form, "email"), role: text(form, "role") }
  const parsed = memberSchema.safeParse({ ...values, password: text(form, "password") })
  if (!parsed.success) {
    const fields: Record<string, string> = {}
    for (const issue of parsed.error.issues) fields[String(issue.path[0])] ??= issue.message
    return { values, fields }
  }

  try {
    await UserModel.create({
      fullName: parsed.data.name,
      email: parsed.data.email,
      password: await bcrypt.hash(parsed.data.password, 12),
      role: parsed.data.role,
      designation: roleLabels[parsed.data.role],
      department: "Sales",
    })
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error
    return { values, fields: { email: "Someone on the team already uses this email." } }
  }
  await logActivity({ type: "team.added", user: admin, detail: parsed.data.name })
  revalidatePath("/team")
  return { done: true }
}

export type TeamActionResult = { ok: true } | { ok: false; error: string }

/** Someone must always be able to manage the team. */
async function isLastAdmin(userId: string): Promise<boolean> {
  const others = await UserModel.countDocuments({
    _id: { $ne: userId },
    isActive: true,
    role: { $in: ["admin", "super-admin"] },
  })
  return others === 0
}

export async function setMemberRole(userId: string, nextRole: string): Promise<TeamActionResult> {
  const admin = await requireAdmin()
  const parsed = z.object({ userId: id, nextRole: role }).safeParse({ userId, nextRole })
  if (!parsed.success) return { ok: false, error: "Reload the page and try again." }
  if (nextRole !== "admin" && (await isLastAdmin(userId))) {
    return { ok: false, error: "This is the only admin. Make someone else an admin first." }
  }
  const user = await UserModel.findByIdAndUpdate(userId, { $set: { role: nextRole } }).select("fullName").lean()
  if (!user) return { ok: false, error: "This person is no longer on the team." }
  await logActivity({
    type: "team.updated",
    user: admin,
    detail: `${user.fullName}'s role to ${roleLabels[parsed.data.nextRole]}`,
  })
  revalidatePath("/team")
  return { ok: true }
}

export async function setMemberActive(userId: string, active: boolean): Promise<TeamActionResult> {
  const admin = await requireAdmin()
  if (!id.safeParse(userId).success) return { ok: false, error: "Reload the page and try again." }
  if (!active && userId === admin.id) return { ok: false, error: "You can't switch off your own account." }
  if (!active && (await isLastAdmin(userId))) {
    return { ok: false, error: "This is the only admin. Make someone else an admin first." }
  }
  const user = await UserModel.findByIdAndUpdate(userId, { $set: { isActive: active === true } }).select("fullName").lean()
  if (!user) return { ok: false, error: "This person is no longer on the team." }
  if (!active) await destroyUserSessions(userId)
  await logActivity({ type: "team.updated", user: admin, detail: `${user.fullName}'s access to ${active ? "on" : "off"}` })
  revalidatePath("/team")
  return { ok: true }
}

export async function resetMemberPassword(_previous: TeamFormState, form: FormData): Promise<TeamFormState> {
  const admin = await requireAdmin()
  const userId = text(form, "userId")
  const password = newPasswordSchema.safeParse(text(form, "password"))
  if (!id.safeParse(userId).success) return { error: "Reload the page and try again." }
  if (!password.success) return { fields: { password: password.error.issues[0].message } }

  const user = await UserModel.findByIdAndUpdate(userId, { $set: { password: await bcrypt.hash(password.data, 12) } })
    .select("fullName")
    .lean()
  if (!user) return { error: "This person is no longer on the team." }
  await destroyUserSessions(userId, { keepCurrent: userId === admin.id })
  await logActivity({ type: "team.password", user: admin, detail: user.fullName })
  return { done: true }
}
