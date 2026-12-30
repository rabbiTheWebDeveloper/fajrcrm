import "server-only"

import { evolution, EvolutionError } from "@/service/whatsapp/evolution"
import { getSync } from "@/service/whatsapp/sync"

import type { ConnectionStatus } from "./types"

export function getWebhookUrl(): string | null {
  const base = process.env.APP_URL?.replace(/\/+$/, "")
  return base ? `${base}/api/webhooks/evolution` : null
}

export async function getConnectionStatus(): Promise<ConnectionStatus> {
  const [sync, state, profile, webhook] = await Promise.all([
    getSync(),
    evolution.getState().catch((error: unknown) => error),
    evolution.getProfile().catch(() => null),
    evolution.getWebhook().catch(() => null),
  ])
  const failed = typeof state !== "string"
  const expectedUrl = getWebhookUrl()

  return {
    state: failed ? "unreachable" : (state as ConnectionStatus["state"]),
    problem: failed ? (state instanceof EvolutionError ? state.message : "Can't reach the WhatsApp server.") : null,
    phone: profile?.phone ?? null,
    profileName: profile?.name ?? null,
    webhook: {
      active: Boolean(webhook?.enabled && expectedUrl && webhook.url === expectedUrl),
      expectedUrl,
      lastCallAt: sync.lastWebhookAt?.toISOString() ?? null,
    },
    sendReadReceipts: sync.sendReadReceipts,
    importedAt: sync.importedAt?.toISOString() ?? null,
    importedMessages: sync.importedMessages,
  }
}
