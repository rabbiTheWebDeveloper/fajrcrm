import "server-only"

import type { InboxCategory } from "@/config/crm"
import { requireSuperAdmin } from "@/lib/session"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { EvolutionError } from "@/service/whatsapp/evolution"
import { clientFor, getNumber, listNumbers } from "@/service/whatsapp/numbers"

import type { ConnectionStatus, NumberItem } from "./types"

export function getWebhookUrl(): string | null {
  const base = process.env.APP_URL?.replace(/\/+$/, "")
  return base ? `${base}/api/webhooks/evolution` : null
}

export async function getNumbers(): Promise<NumberItem[]> {
  await requireSuperAdmin()
  return (await listNumbers()).map(({ _id, label, managed }) => ({ id: _id, label, managed }))
}

function getHost(url: string): string | null {
  try {
    return new URL(url).host
  } catch {
    return null
  }
}

function explain(error: unknown): string {
  if (!(error instanceof EvolutionError)) return "Can't reach the WhatsApp server."
  return error.status === 404 ? "This number no longer exists on the WhatsApp server. Remove it here and add it again." : error.message
}

export async function getConnectionStatus(numberId: string): Promise<ConnectionStatus> {
  const [number, client] = await Promise.all([getNumber(numberId), clientFor(numberId)])
  const [state, profile, webhook, unsortedChats] = await Promise.all([
    client.getState().catch((error: unknown) => ({ error })),
    client.getProfile().catch(() => null),
    client.getWebhook().catch(() => null),
    WaConversationModel.countDocuments({ instance: numberId, category: null }),
  ])
  const failed = typeof state === "object"
  const expectedUrl = getWebhookUrl()
  const active = Boolean(webhook?.enabled && expectedUrl && webhook.url === expectedUrl)

  return {
    state: failed ? "unreachable" : state,
    problem: failed ? explain(state.error) : null,
    phone: profile?.phone ?? null,
    profileName: profile?.name ?? null,
    webhook: {
      active,
      otherHost: webhook?.enabled && webhook.url && !active ? getHost(webhook.url) : null,
      lastCallAt: number.lastWebhookAt?.toISOString() ?? null,
    },
    sendReadReceipts: number.sendReadReceipts,
    category: (number.category as InboxCategory | null) ?? null,
    unsortedChats,
    importedAt: number.importedAt?.toISOString() ?? null,
    importedMessages: number.importedMessages,
  }
}
