"use server"

import { requireAdmin } from "@/lib/session"
import { WaSyncModel } from "@/model/wa-sync-model"
import { logActivity } from "@/service/activity"
import { evolution, EvolutionError, getInstanceName } from "@/service/whatsapp/evolution"
import { getSync } from "@/service/whatsapp/sync"

import { getWebhookUrl } from "./queries"

export type ActionResult = { ok: true } | { ok: false; error: string }

const fail = (error: unknown): { ok: false; error: string } => {
  if (error instanceof EvolutionError) return { ok: false, error: error.message }
  console.error(error)
  return { ok: false, error: "Something went wrong on our side. Try again." }
}

export async function enableWebhook(): Promise<ActionResult> {
  const user = await requireAdmin()
  const url = getWebhookUrl()
  const secret = process.env.EVOLUTION_WEBHOOK_SECRET
  if (!url || !secret) return { ok: false, error: "Add APP_URL and EVOLUTION_WEBHOOK_SECRET to .env first." }

  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) })
    const body = (await response.json()) as { service?: string }
    if (body.service !== "fajr-crm-webhook") throw new Error("Another app answered")
  } catch {
    return { ok: false, error: `The CRM can't be reached at ${new URL(url).origin} yet. Deploy it there, then try again.` }
  }

  try {
    await evolution.setWebhook(url, secret)
    await logActivity({ type: "whatsapp.updated", user, detail: "turned on instant delivery" })
    return { ok: true }
  } catch (error) {
    return fail(error)
  }
}

export async function startPairing(): Promise<{ ok: true; qr: string | null } | { ok: false; error: string }> {
  const user = await requireAdmin()
  try {
    const { qr } = await evolution.connect()
    await logActivity({ type: "whatsapp.updated", user, detail: "started connecting WhatsApp" })
    return { ok: true, qr }
  } catch (error) {
    return fail(error)
  }
}

export async function setReadReceipts(enabled: boolean): Promise<ActionResult> {
  const user = await requireAdmin()
  try {
    await getSync()
    await WaSyncModel.updateOne({ _id: getInstanceName() }, { $set: { sendReadReceipts: enabled === true } })
    await logActivity({ type: "whatsapp.updated", user, detail: `turned read receipts ${enabled === true ? "on" : "off"}` })
    return { ok: true }
  } catch (error) {
    return fail(error)
  }
}
