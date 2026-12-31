"use server"

import bcrypt from "bcryptjs"
import { revalidatePath } from "next/cache"
import { z } from "zod"

import { inboxLabels, inboxViews, type InboxView } from "@/config/crm"
import { resolveInboxes } from "@/lib/inbox-access"
import { newPasswordSchema } from "@/lib/password"
import { destroyUserSessions, requireSuperAdmin, toUserRole } from "@/lib/session"
import { UserModel } from "@/model/user-model"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { logActivity } from "@/service/activity"
import { releaseHiddenChats } from "@/service/assignments"

import { roleLabels } from "./types"

export type TeamFormState = {
  error?: string
  fields?: Record<string, string | undefined>
  values?: Record<string, string>
  done?: boolean
}

const PAGE = "/super-admin/users"

const id = z.string().regex(/^[a-f\d]{24}$/i)
const role = z.enum(["super-admin", "admin", "agent"])
const text = (form: FormData, name: string) => {
  const value = form.get(name)
  return typeof value === "string" ? value : ""
}

/** Agents work in the inboxes picked for them. For admins there is nothing to pick. */
function readInboxes(form: FormData, role: string): { inboxes?: InboxView[]; problem?: Record<string, string> } {
  if (role !== "agent") return {}
  const picked = form.getAll("inboxes")
  const inboxes = inboxViews.filter((view) => picked.includes(view))
  return inboxes.length > 0 ? { inboxes } : { problem: { inboxes: "Pick at least one inbox." } }
}

const detailsSchema = z.object({
  name: z.string().trim().min(2, "Enter the full name.").max(80, "Use at most 80 characters."),
  email: z.email("Enter an email like name@example.com."),
  phone: z.string().trim().max(30, "Use at most 30 characters.").regex(/^[+\d\s()-]*$/, "Use digits only, like 01712345678."),
  role,
})
const memberSchema = detailsSchema.extend({ password: newPasswordSchema })

const readDetails = (form: FormData) => ({
  name: text(form, "name"),
  email: text(form, "email"),
  phone: text(form, "phone"),
  role: text(form, "role"),
  inboxes: form.getAll("inboxes").join(),
})

function toFields(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) fields[String(issue.path[0])] ??= issue.message
  return fields
}

const isTaken = (error: unknown) => (error as { code?: number }).code === 11000
const EMAIL_TAKEN = { email: "Another user already has this email." }

export async function addMember(_previous: TeamFormState, form: FormData): Promise<TeamFormState> {
  const admin = await requireSuperAdmin()
  const values = readDetails(form)
  const parsed = memberSchema.safeParse({ ...values, password: text(form, "password") })
  const { inboxes, problem } = readInboxes(form, values.role)
  if (!parsed.success || problem) return { values, fields: { ...(parsed.success ? {} : toFields(parsed.error)), ...problem } }

  try {
    await UserModel.create({
      fullName: parsed.data.name,
      email: parsed.data.email,
      phone: parsed.data.phone,
      password: await bcrypt.hash(parsed.data.password, 12),
      role: parsed.data.role,
      ...(inboxes ? { inboxes } : {}),
      designation: roleLabels[parsed.data.role],
      department: "Sales",
    })
  } catch (error) {
    if (!isTaken(error)) throw error
    return { values, fields: EMAIL_TAKEN }
  }
  await logActivity({ type: "team.added", user: admin, detail: parsed.data.name })
  revalidatePath(PAGE)
  return { done: true }
}

export type TeamActionResult = { ok: true } | { ok: false; error: string }

const LAST_SUPER_ADMIN = "This is the only super admin. Make someone else one first."

/** Someone must always be able to manage users and numbers. */
async function isLastSuperAdmin(userId: string): Promise<boolean> {
  const others = await UserModel.exists({ _id: { $ne: userId }, isActive: true, role: "super-admin" })
  return others === null
}

export async function updateMember(_previous: TeamFormState, form: FormData): Promise<TeamFormState> {
  const admin = await requireSuperAdmin()
  const userId = text(form, "userId")
  if (!id.safeParse(userId).success) return { error: "Reload the page and try again." }
  const before = await UserModel.findById(userId).select("fullName role inboxes").lean()
  if (!before) return { error: "This user no longer exists." }

  const currentRole = toUserRole(before.role)
  // The own role is not on the form, so nobody locks themselves out by accident.
  const values = { ...readDetails(form), ...(userId === admin.id ? { role: currentRole } : {}) }
  const parsed = detailsSchema.safeParse(values)
  const { inboxes, problem } = readInboxes(form, values.role)
  if (!parsed.success || problem) return { values, fields: { ...(parsed.success ? {} : toFields(parsed.error)), ...problem } }
  const next = parsed.data
  const inboxesChanged = Boolean(inboxes) && inboxes?.join() !== resolveInboxes(currentRole, before.inboxes).join()
  const roleChanged = next.role !== currentRole
  if (roleChanged && next.role !== "super-admin" && (await isLastSuperAdmin(userId))) return { values, error: LAST_SUPER_ADMIN }

  try {
    await UserModel.updateOne(
      { _id: userId },
      { $set: { fullName: next.name, email: next.email.toLowerCase(), phone: next.phone, ...(roleChanged ? { role: next.role } : {}), ...(inboxes ? { inboxes } : {}) } }
    )
  } catch (error) {
    if (!isTaken(error)) throw error
    return { values, fields: EMAIL_TAKEN }
  }
  if (next.name !== before.fullName) {
    await WaConversationModel.updateMany({ "assignedTo.user": userId }, { $set: { "assignedTo.name": next.name } })
  }
  if (inboxes) await releaseHiddenChats(userId)
  if (roleChanged) await logActivity({ type: "team.updated", user: admin, detail: `${next.name}'s role to ${roleLabels[next.role]}` })
  if (inboxes && inboxesChanged) {
    const names = inboxes.map((view) => inboxLabels[view]).join(", ")
    await logActivity({ type: "team.updated", user: admin, detail: `${next.name}'s inboxes to ${names}` })
  }
  if (!roleChanged && !inboxesChanged) await logActivity({ type: "team.updated", user: admin, detail: `the details of ${next.name}` })
  revalidatePath(PAGE)
  return { done: true }
}

export async function setMemberActive(userId: string, active: boolean): Promise<TeamActionResult> {
  const admin = await requireSuperAdmin()
  if (!id.safeParse(userId).success) return { ok: false, error: "Reload the page and try again." }
  if (!active && userId === admin.id) return { ok: false, error: "You can't switch off your own account." }
  if (!active && (await isLastSuperAdmin(userId))) return { ok: false, error: LAST_SUPER_ADMIN }
  const user = await UserModel.findByIdAndUpdate(userId, { $set: { isActive: active === true } }).select("fullName").lean()
  if (!user) return { ok: false, error: "This user no longer exists." }
  if (!active) await destroyUserSessions(userId)
  await logActivity({ type: "team.updated", user: admin, detail: `${user.fullName}'s access to ${active ? "on" : "off"}` })
  revalidatePath(PAGE)
  return { ok: true }
}

export async function signOutMember(userId: string): Promise<TeamActionResult> {
  const admin = await requireSuperAdmin()
  if (!id.safeParse(userId).success) return { ok: false, error: "Reload the page and try again." }
  const user = await UserModel.findById(userId).select("fullName").lean()
  if (!user) return { ok: false, error: "This user no longer exists." }
  await destroyUserSessions(userId, { keepCurrent: userId === admin.id })
  await logActivity({ type: "team.signedOut", user: admin, detail: user.fullName })
  revalidatePath(PAGE)
  return { ok: true }
}

/** Removes the account. What they read, sent and did stays on record under their name. */
export async function deleteMember(userId: string): Promise<TeamActionResult> {
  const admin = await requireSuperAdmin()
  if (!id.safeParse(userId).success) return { ok: false, error: "Reload the page and try again." }
  if (userId === admin.id) return { ok: false, error: "You can't delete your own account." }
  if (await isLastSuperAdmin(userId)) return { ok: false, error: LAST_SUPER_ADMIN }
  const user = await UserModel.findByIdAndDelete(userId).select("fullName").lean()
  if (!user) return { ok: false, error: "This user no longer exists." }
  await destroyUserSessions(userId)
  await WaConversationModel.updateMany({ "assignedTo.user": userId }, { $set: { assignedTo: null } })
  await logActivity({ type: "team.removed", user: admin, detail: user.fullName })
  revalidatePath(PAGE)
  return { ok: true }
}

export async function resetMemberPassword(_previous: TeamFormState, form: FormData): Promise<TeamFormState> {
  const admin = await requireSuperAdmin()
  const userId = text(form, "userId")
  const password = newPasswordSchema.safeParse(text(form, "password"))
  if (!id.safeParse(userId).success) return { error: "Reload the page and try again." }
  if (!password.success) return { fields: { password: password.error.issues[0].message } }

  const user = await UserModel.findByIdAndUpdate(userId, { $set: { password: await bcrypt.hash(password.data, 12) } })
    .select("fullName")
    .lean()
  if (!user) return { error: "This user no longer exists." }
  await destroyUserSessions(userId, { keepCurrent: userId === admin.id })
  await logActivity({ type: "team.password", user: admin, detail: user.fullName })
  return { done: true }
}
