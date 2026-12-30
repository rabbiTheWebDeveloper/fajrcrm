import "server-only"

import Pusher from "pusher"

import { INBOX_CHANNEL, INBOX_EVENT, type InboxChange } from "@/config/realtime"

let client: Pusher | null | undefined

export function getPusher(): Pusher | null {
  if (client !== undefined) return client
  const { PUSHER_APP_ID, PUSHER_APP_KEY, PUSHER_APP_SECRET, PUSHER_CLUSTER } = process.env
  client =
    PUSHER_APP_ID && PUSHER_APP_KEY && PUSHER_APP_SECRET && PUSHER_CLUSTER
      ? new Pusher({
          appId: PUSHER_APP_ID,
          key: PUSHER_APP_KEY,
          secret: PUSHER_APP_SECRET,
          cluster: PUSHER_CLUSTER,
          useTLS: true,
          timeout: 5000,
        })
      : null
  return client
}

/** What the browser needs to connect. The key is public by design; the secret never leaves the server. */
export function getRealtimeConfig(): { key: string; cluster: string } | null {
  const { PUSHER_APP_KEY, PUSHER_CLUSTER } = process.env
  return getPusher() && PUSHER_APP_KEY && PUSHER_CLUSTER ? { key: PUSHER_APP_KEY, cluster: PUSHER_CLUSTER } : null
}

/**
 * Tells open browsers that something changed. Carries ids only, never message text: browsers fetch the
 * content themselves with their own login.
 */
export async function publishChange(change: InboxChange): Promise<void> {
  try {
    await getPusher()?.trigger(INBOX_CHANNEL, INBOX_EVENT, change)
  } catch (error) {
    // Browsers also refresh on a timer, so a missed signal only costs a few seconds.
    console.error("Realtime signal failed", error instanceof Error ? error.message : error)
  }
}
