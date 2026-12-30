import "server-only"

import type { RawContact, RawMessage } from "./parse"

/** Safe to show to the team: messages never contain the key or server internals. */
export class EvolutionError extends Error {
  constructor(
    message: string,
    readonly reason: "config" | "unreachable" | "auth" | "rejected",
    readonly status?: number
  ) {
    super(message)
  }
}

function getConfig() {
  const { EVOLUTION_API_URL, EVOLUTION_INSTANCE, EVOLUTION_API_KEY } = process.env
  if (!EVOLUTION_API_URL || !EVOLUTION_INSTANCE || !EVOLUTION_API_KEY) {
    throw new EvolutionError("WhatsApp is not set up. Add the EVOLUTION_ settings to .env.", "config")
  }
  return { url: EVOLUTION_API_URL.replace(/\/+$/, ""), instance: EVOLUTION_INSTANCE, key: EVOLUTION_API_KEY }
}

export function getInstanceName(): string {
  return process.env.EVOLUTION_INSTANCE ?? "default"
}

async function call<T>(path: string, { body, timeout = 20_000 }: { body?: unknown; timeout?: number } = {}): Promise<T> {
  const { url, instance, key } = getConfig()
  const target = `${url}${path.replace(":instance", encodeURIComponent(instance))}`

  let response: Response
  try {
    response = await fetch(target, {
      method: body === undefined ? "GET" : "POST",
      headers: { apikey: key, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(timeout),
    })
  } catch {
    throw new EvolutionError("Can't reach the WhatsApp server. Try again in a moment.", "unreachable")
  }

  const data = (await response.json().catch(() => null)) as unknown
  if (response.ok) return data as T

  if (response.status === 401 || response.status === 403) {
    throw new EvolutionError("The WhatsApp server refused our key. Check EVOLUTION_API_KEY.", "auth", response.status)
  }
  const details = JSON.stringify((data as { response?: unknown })?.response ?? "")
  if (/"exists":\s*false/.test(details)) {
    throw new EvolutionError("This number is not on WhatsApp.", "rejected", response.status)
  }
  if (/Connection Closed|not connected/i.test(details)) {
    throw new EvolutionError("WhatsApp is disconnected. Reconnect it in Settings.", "rejected", response.status)
  }
  console.error("Evolution API error", response.status, path, details.slice(0, 300))
  throw new EvolutionError("WhatsApp did not accept this. Try again.", "rejected", response.status)
}

export type ConnectionState = "open" | "connecting" | "close"

type Quoted = { key: { id: string } }

export const evolution = {
  async getState(): Promise<ConnectionState> {
    const data = await call<{ instance?: { state?: ConnectionState } }>("/instance/connectionState/:instance", {
      timeout: 8000,
    })
    return data.instance?.state ?? "close"
  },

  async getProfile(): Promise<{ phone: string | null; name: string | null } | null> {
    const list = await call<{ name?: string; ownerJid?: string; profileName?: string }[]>(
      `/instance/fetchInstances?instanceName=${encodeURIComponent(getInstanceName())}`,
      { timeout: 8000 }
    )
    const own = Array.isArray(list) ? list.find((item) => item.name === getInstanceName()) : undefined
    return own ? { phone: own.ownerJid?.split("@")[0].split(":")[0] ?? null, name: own.profileName ?? null } : null
  },

  /** Starts pairing. Returns a QR code image to scan with the phone. */
  async connect(): Promise<{ qr: string | null }> {
    const data = await call<{ base64?: string }>("/instance/connect/:instance")
    return { qr: data.base64 ?? null }
  },

  async getWebhook(): Promise<{ enabled: boolean; url: string } | null> {
    return call("/webhook/find/:instance", { timeout: 8000 })
  },

  async setWebhook(url: string, secret: string): Promise<void> {
    await call("/webhook/set/:instance", {
      body: {
        webhook: {
          enabled: true,
          url,
          headers: { "x-webhook-secret": secret },
          byEvents: false,
          base64: false,
          events: [
            "MESSAGES_UPSERT",
            "MESSAGES_EDITED",
            "MESSAGES_UPDATE",
            "MESSAGES_DELETE",
            "SEND_MESSAGE",
            "CONTACTS_UPDATE",
            "CONNECTION_UPDATE",
          ],
        },
      },
    })
  },

  async sendText(to: string, text: string, quoted?: Quoted): Promise<RawMessage> {
    return call("/message/sendText/:instance", { body: { number: to, text, quoted }, timeout: 45_000 })
  },

  async sendMedia(
    to: string,
    media: {
      mediatype: "image" | "video" | "audio" | "document"
      mimetype: string
      fileName: string
      caption?: string
      base64: string
    },
    quoted?: Quoted
  ): Promise<RawMessage> {
    const { base64, ...rest } = media
    return call("/message/sendMedia/:instance", { body: { number: to, ...rest, media: base64, quoted }, timeout: 120_000 })
  },

  async sendVoice(to: string, base64: string): Promise<RawMessage> {
    return call("/message/sendWhatsAppAudio/:instance", { body: { number: to, audio: base64 }, timeout: 120_000 })
  },

  async markRead(messages: { remoteJid: string; id: string }[]): Promise<void> {
    await call("/chat/markMessageAsRead/:instance", {
      body: { readMessages: messages.map((message) => ({ ...message, fromMe: false })) },
    })
  },

  async getMedia(keyId: string): Promise<{ base64: string; mimetype: string; fileName: string } | null> {
    return call("/chat/getBase64FromMediaMessage/:instance", {
      body: { message: { key: { id: keyId } } },
      timeout: 60_000,
    })
  },

  async checkNumber(digits: string): Promise<{ exists: boolean; jid: string; name?: string }> {
    const list = await call<{ exists: boolean; jid: string; name?: string }[]>("/chat/whatsappNumbers/:instance", {
      body: { numbers: [digits] },
    })
    return list[0] ?? { exists: false, jid: "" }
  },

  async findMessages(options: { page: number; limit: number; keyId?: string }): Promise<{
    records: RawMessage[]
    total: number
    pages: number
  }> {
    const data = await call<{ messages?: { records: RawMessage[]; total: number; pages: number } }>(
      "/chat/findMessages/:instance",
      {
        body: { where: options.keyId ? { key: { id: options.keyId } } : {}, page: options.page, offset: options.limit },
        timeout: 45_000,
      }
    )
    return data.messages ?? { records: [], total: 0, pages: 0 }
  },

  async findContacts(): Promise<RawContact[]> {
    const list = await call<RawContact[]>("/chat/findContacts/:instance", { body: { where: {} }, timeout: 45_000 })
    return Array.isArray(list) ? list : []
  },

  async findChats(): Promise<{ remoteJid: string; unreadCount?: number | null }[]> {
    const list = await call<{ remoteJid: string; unreadCount?: number | null }[]>("/chat/findChats/:instance", {
      body: {},
      timeout: 60_000,
    })
    return Array.isArray(list) ? list : []
  },
}
