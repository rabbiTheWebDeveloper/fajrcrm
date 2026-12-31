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

type CallOptions = { key: string; method?: "GET" | "POST" | "DELETE"; body?: unknown; timeout?: number }

async function call<T>(path: string, { key, body, method, timeout = 20_000 }: CallOptions): Promise<T> {
  const server = process.env.EVOLUTION_API_URL?.replace(/\/+$/, "")
  if (!server) throw new EvolutionError("WhatsApp is not set up. Add EVOLUTION_API_URL to .env.", "config")

  let response: Response
  try {
    response = await fetch(`${server}${path}`, {
      method: method ?? (body === undefined ? "GET" : "POST"),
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
    throw new EvolutionError("The WhatsApp server refused the key of this number.", "auth", response.status)
  }
  const details = JSON.stringify((data as { response?: unknown })?.response ?? "")
  if (/"exists":\s*false/.test(details)) {
    throw new EvolutionError("This number is not on WhatsApp.", "rejected", response.status)
  }
  if (/Connection Closed|not connected/i.test(details)) {
    throw new EvolutionError("WhatsApp is disconnected. A super admin can reconnect it.", "rejected", response.status)
  }
  console.error("Evolution API error", response.status, path, details.slice(0, 300))
  throw new EvolutionError("WhatsApp did not accept this. Try again.", "rejected", response.status)
}

export type ConnectionState = "open" | "connecting" | "close"

type Quoted = { key: { id: string } }

/** Talks to the WhatsApp server on behalf of one of our numbers. Get one with `clientFor`. */
export class EvolutionClient {
  constructor(
    readonly instance: string,
    private readonly key: string
  ) {}

  private call<T>(path: string, options: Omit<CallOptions, "key"> = {}): Promise<T> {
    // Paths without a query are about this instance; its name goes last.
    const target = path.includes("?") ? path : `${path}/${encodeURIComponent(this.instance)}`
    return call<T>(target, { ...options, key: this.key })
  }

  async getState(): Promise<ConnectionState> {
    const data = await this.call<{ instance?: { state?: ConnectionState } }>("/instance/connectionState", {
      timeout: 8000,
    })
    return data.instance?.state ?? "close"
  }

  async getProfile(): Promise<{ phone: string | null; name: string | null } | null> {
    const list = await this.call<{ name?: string; ownerJid?: string; profileName?: string }[]>(
      `/instance/fetchInstances?instanceName=${encodeURIComponent(this.instance)}`,
      { timeout: 8000 }
    )
    const own = Array.isArray(list) ? list.find((item) => item.name === this.instance) : undefined
    return own ? { phone: own.ownerJid?.split("@")[0].split(":")[0] ?? null, name: own.profileName ?? null } : null
  }

  /** Starts pairing. Returns a QR code image to scan with the phone. */
  async connect(): Promise<{ qr: string | null }> {
    const data = await this.call<{ base64?: string }>("/instance/connect")
    return { qr: data.base64 ?? null }
  }

  async getWebhook(): Promise<{ enabled: boolean; url: string } | null> {
    return this.call("/webhook/find", { timeout: 8000 })
  }

  async setWebhook(url: string, secret: string, enabled = true): Promise<void> {
    await this.call("/webhook/set", {
      body: {
        webhook: {
          enabled,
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
  }

  async sendText(to: string, text: string, quoted?: Quoted): Promise<RawMessage> {
    return this.call("/message/sendText", { body: { number: to, text, quoted }, timeout: 45_000 })
  }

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
    return this.call("/message/sendMedia", { body: { number: to, ...rest, media: base64, quoted }, timeout: 120_000 })
  }

  async sendVoice(to: string, base64: string): Promise<RawMessage> {
    return this.call("/message/sendWhatsAppAudio", { body: { number: to, audio: base64 }, timeout: 120_000 })
  }

  async markRead(messages: { remoteJid: string; id: string }[]): Promise<void> {
    await this.call("/chat/markMessageAsRead", {
      body: { readMessages: messages.map((message) => ({ ...message, fromMe: false })) },
    })
  }

  async getMedia(keyId: string): Promise<{ base64: string; mimetype: string; fileName: string } | null> {
    return this.call("/chat/getBase64FromMediaMessage", {
      body: { message: { key: { id: keyId } } },
      timeout: 60_000,
    })
  }

  async checkNumber(digits: string): Promise<{ exists: boolean; jid: string; name?: string }> {
    const list = await this.call<{ exists: boolean; jid: string; name?: string }[]>("/chat/whatsappNumbers", {
      body: { numbers: [digits] },
    })
    return list[0] ?? { exists: false, jid: "" }
  }

  /** Null when there is no photo, or when their privacy settings hide it from us. */
  async getPhotoUrl(jid: string): Promise<string | null> {
    const data = await this.call<{ profilePictureUrl?: string | null }>("/chat/fetchProfilePictureUrl", {
      body: { number: jid },
      timeout: 15_000,
    })
    return data?.profilePictureUrl ?? null
  }

  async findMessages(options: { page: number; limit: number; keyId?: string }): Promise<{
    records: RawMessage[]
    total: number
    pages: number
  }> {
    const data = await this.call<{ messages?: { records: RawMessage[]; total: number; pages: number } }>(
      "/chat/findMessages",
      {
        body: { where: options.keyId ? { key: { id: options.keyId } } : {}, page: options.page, offset: options.limit },
        timeout: 45_000,
      }
    )
    return data.messages ?? { records: [], total: 0, pages: 0 }
  }

  async findContacts(): Promise<RawContact[]> {
    const list = await this.call<RawContact[]>("/chat/findContacts", { body: { where: {} }, timeout: 45_000 })
    return Array.isArray(list) ? list : []
  }

  async findChats(): Promise<{ remoteJid: string; unreadCount?: number | null }[]> {
    const list = await this.call<{ remoteJid: string; unreadCount?: number | null }[]>("/chat/findChats", {
      body: {},
      timeout: 60_000,
    })
    return Array.isArray(list) ? list : []
  }

  /** Signs the phone out. The instance stays, ready to be connected again. */
  async logout(): Promise<void> {
    await this.call("/instance/logout", { method: "DELETE" })
  }
}

/** Creating and deleting numbers needs the server's own key, which is optional. */
export const evolutionServer = {
  canCreate: () => Boolean(process.env.EVOLUTION_GLOBAL_KEY),

  async create(instance: string): Promise<{ token: string; qr: string | null }> {
    const key = process.env.EVOLUTION_GLOBAL_KEY
    if (!key) throw new EvolutionError("Add EVOLUTION_GLOBAL_KEY to .env to create numbers here.", "config")
    const data = await call<{ hash?: string | { apikey?: string }; qrcode?: { base64?: string } }>("/instance/create", {
      key,
      // The CRM leaves groups out, so the server need not collect them either.
      body: { instanceName: instance, integration: "WHATSAPP-BAILEYS", qrcode: true, groupsIgnore: true },
      timeout: 45_000,
    })
    const token = typeof data.hash === "string" ? data.hash : data.hash?.apikey
    if (!token) throw new EvolutionError("The WhatsApp server did not return a token.", "rejected")
    return { token, qr: data.qrcode?.base64 ?? null }
  },

  async remove(instance: string): Promise<void> {
    const key = process.env.EVOLUTION_GLOBAL_KEY
    if (!key) throw new EvolutionError("Add EVOLUTION_GLOBAL_KEY to .env to delete this number.", "config")
    const name = encodeURIComponent(instance)
    await call(`/instance/logout/${name}`, { key, method: "DELETE" }).catch(() => {})
    await call(`/instance/delete/${name}`, { key, method: "DELETE" }).catch((error) => {
      if (!(error instanceof EvolutionError && error.status === 404)) throw error
    })
  },
}
