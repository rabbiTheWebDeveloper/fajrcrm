"use client"

import type Pusher from "pusher-js"
import { createContext, use, useEffect, useEffectEvent, useMemo, useRef, useState } from "react"

import { INBOX_CHANNEL, INBOX_EVENT, type InboxChange } from "@/config/realtime"
import { request } from "@/lib/fetcher"

type Listener = (change: InboxChange) => void

type Realtime = {
  /** False means live updates are off and screens refresh on a short timer instead. */
  connected: boolean
  client: Pusher | null
  listen: (listener: Listener) => () => void
}

const RealtimeContext = createContext<Realtime>({ connected: false, client: null, listen: () => () => {} })

type RealtimeConfig = { config: { key: string; cluster: string } | null }

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const [client, setClient] = useState<Pusher | null>(null)
  const [connected, setConnected] = useState(false)
  const listeners = useRef(new Set<Listener>())

  useEffect(() => {
    let cancelled = false
    let pusher: Pusher | undefined

    async function connect() {
      const { config } = await request<RealtimeConfig>("/api/realtime/config")
      if (!config || cancelled) return
      const { default: PusherClient } = await import("pusher-js")
      if (cancelled) return
      pusher = new PusherClient(config.key, {
        cluster: config.cluster,
        channelAuthorization: { endpoint: "/api/realtime/auth", transport: "ajax" },
      })
      const channel = pusher.subscribe(INBOX_CHANNEL)
      channel.bind("pusher:subscription_succeeded", () => {
        setConnected(true)
        // Catch up on what happened while the connection was down.
        listeners.current.forEach((listener) => listener({ conversationIds: [], connection: true }))
      })
      channel.bind("pusher:subscription_error", () => setConnected(false))
      channel.bind(INBOX_EVENT, (change: InboxChange) => listeners.current.forEach((listener) => listener(change)))
      pusher.connection.bind("state_change", ({ current }: { current: string }) => {
        if (current !== "connected") setConnected(false)
      })
      setClient(pusher)
    }
    // Without live updates everything still works, only on a timer.
    connect().catch(() => {})

    return () => {
      cancelled = true
      pusher?.disconnect()
    }
  }, [])

  const value = useMemo<Realtime>(
    () => ({
      connected,
      client,
      listen: (listener) => {
        listeners.current.add(listener)
        return () => listeners.current.delete(listener)
      },
    }),
    [connected, client]
  )

  return <RealtimeContext value={value}>{children}</RealtimeContext>
}

export const useRealtime = () => use(RealtimeContext)

/** Calls back when chats change, at most every 300 ms however fast messages come in. */
export function useInboxChanges(callback: (change: InboxChange) => void) {
  const { listen } = useRealtime()
  const onChange = useEffectEvent(callback)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let waiting: InboxChange | null = null
    const stop = listen((change) => {
      // An empty list means "anything may have changed" and has to stay that way when changes are combined.
      const everything = change.conversationIds.length === 0 || waiting?.conversationIds.length === 0
      waiting = {
        conversationIds: everything ? [] : [...(waiting?.conversationIds ?? []), ...change.conversationIds],
        connection: change.connection || waiting?.connection,
      }
      timer ??= setTimeout(() => {
        timer = undefined
        const next = waiting
        waiting = null
        if (next) onChange(next)
      }, 300)
    })
    return () => {
      stop()
      clearTimeout(timer)
    }
  }, [listen])
}
