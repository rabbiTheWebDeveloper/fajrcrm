import { createHash, timingSafeEqual } from "node:crypto"

import { getInstanceName } from "@/service/whatsapp/evolution"
import { handleWebhook, type WebhookPayload } from "@/service/whatsapp/webhook"

const digest = (value: string) => createHash("sha256").update(value).digest()

function isFromEvolution(request: Request): boolean {
  const secret = process.env.EVOLUTION_WEBHOOK_SECRET
  const given = request.headers.get("x-webhook-secret")
  return Boolean(secret && given && timingSafeEqual(digest(secret), digest(given)))
}

/** Lets Settings check that this address can be reached from outside before switching the webhook on. */
export function GET() {
  return Response.json({ ok: true, service: "fajr-crm-webhook" })
}

export async function POST(request: Request) {
  if (!isFromEvolution(request)) return Response.json({ error: "Not allowed" }, { status: 401 })

  const payload = (await request.json().catch(() => null)) as WebhookPayload | null
  if (!payload?.event) return Response.json({ error: "Not a webhook call" }, { status: 400 })
  if (payload.instance && payload.instance !== getInstanceName()) return Response.json({ ok: true, ignored: true })

  try {
    await handleWebhook(payload)
    return Response.json({ ok: true })
  } catch (error) {
    console.error("Webhook failed", payload.event, error)
    // Evolution tries again on an error, and handling the same call twice is safe.
    return Response.json({ error: "Could not store this" }, { status: 500 })
  }
}
