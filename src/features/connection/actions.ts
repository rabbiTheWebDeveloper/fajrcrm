"use server"

import { randomBytes } from "node:crypto"

import { revalidatePath } from "next/cache"
import { after } from "next/server"
import { z } from "zod"

import { inboxCategories, inboxLabels, type InboxCategory } from "@/config/crm"
import { publishChange } from "@/lib/realtime"
import { seal } from "@/lib/secret-box"
import { requireSuperAdmin } from "@/lib/session"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { WaSyncModel } from "@/model/wa-sync-model"
import { logActivity } from "@/service/activity"
import { releaseHiddenChats } from "@/service/assignments"
import { EvolutionClient, EvolutionError, evolutionServer, type ConnectionState } from "@/service/whatsapp/evolution"
import { clientFor, findNumber, getNumber, listNumbers } from "@/service/whatsapp/numbers"

import { getWebhookUrl } from "./queries"

export type ActionResult = { ok: true } | { ok: false; error: string }

const PAGE = "/super-admin/whatsapp"

const fail = (error: unknown): { ok: false; error: string } => {
  if (error instanceof EvolutionError) return { ok: false, error: error.message }
  console.error(error)
  return { ok: false, error: "Something went wrong on our side. Try again." }
}

/** Open inboxes show the numbers too. */
async function announce(): Promise<void> {
  revalidatePath(PAGE)
  await publishChange({ conversationIds: [], connection: true })
}

/** Null when WhatsApp can reach the CRM at its public address, otherwise what is wrong. */
async function checkWebhookAddress(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) })
    const body = (await response.json()) as { service?: string }
    if (body.service === "fajr-crm-webhook") return null
  } catch {
    // Same answer as when another app is there.
  }
  return `The CRM can't be reached at ${new URL(url).origin} yet. Deploy it there, then try again.`
}

export async function enableWebhook(numberId: string): Promise<ActionResult> {
  const user = await requireSuperAdmin()
  const url = getWebhookUrl()
  const secret = process.env.EVOLUTION_WEBHOOK_SECRET
  if (!url || !secret) return { ok: false, error: "Add APP_URL and EVOLUTION_WEBHOOK_SECRET to .env first." }

  try {
    const number = await getNumber(numberId)
    const problem = await checkWebhookAddress(url)
    if (problem) return { ok: false, error: problem }
    await (await clientFor(numberId)).setWebhook(url, secret)
    await logActivity({ type: "whatsapp.updated", user, detail: `turned on instant delivery for ${number.label}` })
    return { ok: true }
  } catch (error) {
    return fail(error)
  }
}

const labelSchema = z.string().trim().min(2, "Enter a name, like Admissions.").max(40, "Use at most 40 characters.")
const existingSchema = z.object({
  instance: z.string().trim().min(1, "Enter the instance name.").max(100, "Use at most 100 characters."),
  token: z.string().trim().min(1, "Enter the token.").max(300, "This is too long for a token."),
})

async function isLabelTaken(label: string, exceptId?: string): Promise<boolean> {
  const numbers = await listNumbers()
  return numbers.some((number) => number._id !== exceptId && number.label.toLowerCase() === label.toLowerCase())
}
const LABEL_TAKEN = "Another number already has this name."

export type AddNumberState = {
  error?: string
  fields?: Record<string, string | undefined>
  /** Sent back so nothing has to be typed twice. Never contains the token. */
  values?: Record<string, string>
  added?: { id: string; label: string; connected: boolean; qr: string | null }
}

const text = (form: FormData, name: string) => {
  const value = form.get(name)
  return typeof value === "string" ? value : ""
}

/** Adds a number: a new one on the WhatsApp server, or an instance that is already there. */
export async function addNumber(_previous: AddNumberState, form: FormData): Promise<AddNumberState> {
  const user = await requireSuperAdmin()
  const isNew = text(form, "mode") === "new"
  const values = { label: text(form, "label"), instance: text(form, "instance") }

  const fields: Record<string, string | undefined> = {}
  const label = labelSchema.safeParse(values.label)
  if (!label.success) fields.label = label.error.issues[0].message
  else if (await isLabelTaken(label.data)) fields.label = LABEL_TAKEN
  const existing = isNew ? null : existingSchema.safeParse({ ...values, token: text(form, "token") })
  if (existing && !existing.success) for (const issue of existing.error.issues) fields[String(issue.path[0])] ??= issue.message
  if (!label.success || fields.label || existing?.success === false) return { values, fields }

  try {
    let instance: string
    let token: string
    let qr: string | null = null
    let state: ConnectionState = "close"
    if (existing) {
      ;({ instance, token } = existing.data)
      if (await findNumber(instance)) return { values, fields: { instance: "This number is already in the CRM." } }
      const checked = await checkInstance(instance, token)
      if ("fields" in checked) return { values, fields: checked.fields }
      state = checked.state
    } else {
      instance = `crm-${randomBytes(5).toString("hex")}`
      ;({ token, qr } = await evolutionServer.create(instance))
    }

    // Also brings back a number that was removed before, together with its chats.
    await WaSyncModel.updateOne(
      { _id: instance },
      {
        $set: { label: label.data, token: seal(token), managed: isNew, removedAt: null, addedAt: new Date(), state, stateAt: new Date() },
      },
      { upsert: true, setDefaultsOnInsert: true }
    )
    await logActivity({ type: "whatsapp.updated", user, detail: `added the WhatsApp number ${label.data}` })
    // A new number has no other listener that this could replace.
    if (isNew) after(() => connectWebhookQuietly(instance))
    if (state !== "open" && !qr) qr = await getQr(instance)
    await announce()
    return { added: { id: instance, label: label.data, connected: state === "open", qr } }
  } catch (error) {
    return { values, error: fail(error).error }
  }
}

async function checkInstance(
  instance: string,
  token: string
): Promise<{ state: ConnectionState } | { fields: Record<string, string> }> {
  try {
    return { state: await new EvolutionClient(instance, token).getState() }
  } catch (error) {
    if (error instanceof EvolutionError && error.status === 404) {
      return { fields: { instance: "The WhatsApp server has no instance with this name." } }
    }
    if (error instanceof EvolutionError && error.reason === "auth") {
      return { fields: { token: "The name and token don't belong together. Copy both from Evolution." } }
    }
    throw error
  }
}

const getQr = (instance: string) =>
  clientFor(instance)
    .then((client) => client.connect())
    .then(({ qr }) => qr)
    .catch(() => null)

async function connectWebhookQuietly(instance: string): Promise<void> {
  const url = getWebhookUrl()
  const secret = process.env.EVOLUTION_WEBHOOK_SECRET
  if (!url || !secret || (await checkWebhookAddress(url))) return
  await clientFor(instance)
    .then((client) => client.setWebhook(url, secret))
    .catch(() => {})
}

export async function startPairing(numberId: string): Promise<{ ok: true; qr: string | null } | { ok: false; error: string }> {
  const user = await requireSuperAdmin()
  try {
    const number = await getNumber(numberId)
    const { qr } = await (await clientFor(numberId)).connect()
    await logActivity({ type: "whatsapp.updated", user, detail: `started connecting the phone of ${number.label}` })
    return { ok: true, qr }
  } catch (error) {
    return fail(error)
  }
}

export async function renameNumber(numberId: string, name: string): Promise<ActionResult> {
  const user = await requireSuperAdmin()
  const label = labelSchema.safeParse(name)
  if (!label.success) return { ok: false, error: label.error.issues[0].message }
  try {
    const number = await getNumber(numberId)
    if (number.label === label.data) return { ok: true }
    if (await isLabelTaken(label.data, numberId)) return { ok: false, error: LABEL_TAKEN }
    await WaSyncModel.updateOne({ _id: numberId }, { $set: { label: label.data } })
    await logActivity({ type: "whatsapp.updated", user, detail: `renamed the WhatsApp number ${number.label} to ${label.data}` })
    await announce()
    return { ok: true }
  } catch (error) {
    return fail(error)
  }
}

export async function disconnectPhone(numberId: string): Promise<ActionResult> {
  const user = await requireSuperAdmin()
  try {
    const number = await getNumber(numberId)
    await (await clientFor(numberId)).logout()
    await WaSyncModel.updateOne({ _id: numberId }, { $set: { state: "close", stateAt: new Date() } })
    await logActivity({ type: "whatsapp.updated", user, detail: `disconnected the phone of ${number.label}` })
    await announce()
    return { ok: true }
  } catch (error) {
    return fail(error)
  }
}

/** Takes the number out of the CRM. Its chats stay readable. */
export async function removeNumber(numberId: string): Promise<ActionResult> {
  const user = await requireSuperAdmin()
  try {
    const number = await getNumber(numberId)
    if (number.managed) await evolutionServer.remove(numberId)
    else await stopWebhook(numberId)
    await WaSyncModel.updateOne({ _id: numberId }, { $set: { removedAt: new Date(), token: null, state: "unknown" } })
    await logActivity({ type: "whatsapp.updated", user, detail: `removed the WhatsApp number ${number.label}` })
    await announce()
    return { ok: true }
  } catch (error) {
    return fail(error)
  }
}

/** Only an improvement: calls for numbers that are not in the CRM are ignored anyway. */
async function stopWebhook(numberId: string): Promise<void> {
  const url = getWebhookUrl()
  const secret = process.env.EVOLUTION_WEBHOOK_SECRET
  if (!url || !secret) return
  try {
    const client = await clientFor(numberId)
    const current = await client.getWebhook()
    if (current?.enabled && current.url === url) await client.setWebhook(url, secret, false)
  } catch {
    // The number can be removed even when the server is down.
  }
}

export async function setReadReceipts(numberId: string, enabled: boolean): Promise<ActionResult> {
  const user = await requireSuperAdmin()
  try {
    const number = await getNumber(numberId)
    await WaSyncModel.updateOne({ _id: numberId }, { $set: { sendReadReceipts: enabled === true } })
    await logActivity({
      type: "whatsapp.updated",
      user,
      detail: `turned read receipts ${enabled === true ? "on" : "off"} for ${number.label}`,
    })
    return { ok: true }
  } catch (error) {
    return fail(error)
  }
}

/** Picks the inbox for new chats on this number. Chats that are already here stay where they are. */
export async function setNumberCategory(numberId: string, category: InboxCategory | null): Promise<ActionResult> {
  const user = await requireSuperAdmin()
  const parsed = z.enum(inboxCategories).nullable().safeParse(category)
  if (!parsed.success) return { ok: false, error: "Reload the page and try again." }
  try {
    const number = await getNumber(numberId)
    await WaSyncModel.updateOne({ _id: numberId }, { $set: { category: parsed.data } })
    await logActivity({
      type: "whatsapp.updated",
      user,
      detail: `set the inbox for new chats on ${number.label} to ${inboxLabels[parsed.data ?? "unsorted"]}`,
    })
    return { ok: true }
  } catch (error) {
    return fail(error)
  }
}

/** Moves the chats on this number that nobody has sorted yet to the number's own inbox. */
export async function sortNumberChats(numberId: string): Promise<{ ok: true; moved: number } | { ok: false; error: string }> {
  const user = await requireSuperAdmin()
  try {
    const number = await getNumber(numberId)
    if (!number.category) return { ok: false, error: "Pick an inbox for this number first." }
    const { modifiedCount: moved } = await WaConversationModel.updateMany(
      { instance: numberId, category: null },
      { $set: { category: number.category } }
    )
    if (moved > 0) {
      await releaseHiddenChats()
      await logActivity({
        type: "whatsapp.updated",
        user,
        detail: `moved ${moved === 1 ? "1 chat" : `${moved} chats`} on ${number.label} to ${inboxLabels[number.category as InboxCategory]}`,
      })
      await announce()
    }
    return { ok: true, moved }
  } catch (error) {
    return fail(error)
  }
}
