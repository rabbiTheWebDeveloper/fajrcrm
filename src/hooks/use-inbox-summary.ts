"use client"

import useSWR from "swr"

import { useInboxChanges, useRealtime } from "@/components/shared/realtime"
import type { InboxView } from "@/config/crm"
import { request } from "@/lib/fetcher"

type InboxSummary = {
  unreadChats: number
  unreadByInbox: Record<InboxView, number>
  numbers: { id: string; label: string; state: "open" | "connecting" | "close" | "unreachable" | "unknown" }[]
  imported: boolean
}

export function useInboxSummary() {
  const { connected } = useRealtime()
  // Asking for the summary also makes the server look for new WhatsApp messages, so keep asking.
  const result = useSWR("/api/inbox/summary", request<InboxSummary>, { refreshInterval: connected ? 15_000 : 8_000 })
  useInboxChanges(() => void result.mutate())
  return result
}
