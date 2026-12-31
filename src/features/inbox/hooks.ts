"use client"

import { usePathname, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useState } from "react"
import useSWR from "swr"
import useSWRInfinite from "swr/infinite"

import { useInboxChanges, useRealtime } from "@/components/shared/realtime"
import type { InboxView } from "@/config/crm"
import { VIEWING_CHANNEL_PREFIX } from "@/config/realtime"
import { useInboxSummary } from "@/hooks/use-inbox-summary"
import { request } from "@/lib/fetcher"
import { isCompletePhone, normalizePhone } from "@/lib/phone"

import type { ChatEvent, ConversationItem, InboxFilter, MessageItem, Page, Person, PersonPreview, Teammate } from "./types"

/** Timer for when live updates are off, and a slow safety net when they are on. */
const useRefreshInterval = () => (useRealtime().connected ? 60_000 : 6_000)

const uniqueById = <T extends { id: string }>(items: T[]) => [...new Map(items.map((item) => [item.id, item])).values()]

/** The open chat lives in the URL, so it survives a reload and can be shared with a teammate. */
export function useOpenChat() {
  const pathname = usePathname()
  const chatId = useSearchParams().get("chat")

  const openChat = useCallback(
    (id: string | null) => {
      const url = id ? `${pathname}?chat=${id}` : pathname
      // Moving between chats replaces the entry, so Back leaves the chat instead of replaying every chat opened.
      if (id && new URLSearchParams(window.location.search).has("chat")) window.history.replaceState(null, "", url)
      else window.history.pushState(null, "", url)
    },
    [pathname]
  )
  return { chatId: chatId && /^[a-f\d]{24}$/i.test(chatId) ? chatId : null, openChat }
}

/** "?new=" opens the form for a new chat, so other pages can link to it with someone's number filled in. */
export function useNewChat() {
  const phone = useSearchParams().get("new")

  const setNewChat = useCallback((next: string | null) => {
    const url = new URL(window.location.href)
    if (next === null) url.searchParams.delete("new")
    else url.searchParams.set("new", next)
    // No entry of its own: Back should not bring back a form someone closed.
    window.history.replaceState(null, "", url)
  }, [])
  return { phone, setNewChat }
}

/** Who has this number, asked once it is typed in full. */
export function usePersonLookup(input: string, numberId: string | undefined) {
  const typed = normalizePhone(input)
  const digits = typed && isCompletePhone(typed) ? typed : null
  const settled = useDebounced(digits, 600)
  const isCurrent = digits !== null && digits === settled
  const { data, error, isLoading } = useSWR<PersonPreview, Error>(
    isCurrent && numberId ? `/api/inbox/lookup?${new URLSearchParams({ phone: `+${digits}`, number: numberId })}` : null,
    request<PersonPreview>,
    { revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false }
  )
  return { person: data, error: error?.message, isLoading: isLoading || (digits !== null && !isCurrent) }
}

export function useDebounced<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}

/** Names the number a chat is on. Null while there is only one, as it would say the same everywhere. */
export function useNumberLabel(): (numberId: string) => string | null {
  const { data } = useInboxSummary()
  return (numberId) => {
    if (!data) return null
    const number = data.numbers.find((item) => item.id === numberId)
    if (!number) return "Removed number"
    return data.numbers.length > 1 ? number.label : null
  }
}

export function useConversations(view: InboxView | null, filter: InboxFilter, search: string, numberId: string | null) {
  const refreshInterval = useRefreshInterval()
  const result = useSWRInfinite(
    (_index: number, previous: Page<ConversationItem> | null) => {
      if (previous && !previous.nextCursor) return null
      const params = new URLSearchParams(search ? { q: search } : { filter })
      if (view && !search) params.set("inbox", view)
      if (numberId && !search) params.set("number", numberId)
      if (previous?.nextCursor) params.set("cursor", previous.nextCursor)
      return `/api/inbox/conversations?${params}`
    },
    request<Page<ConversationItem>>,
    { refreshInterval, revalidateFirstPage: true, keepPreviousData: false }
  )
  useInboxChanges(() => void result.mutate())

  const pages = result.data ?? []
  return {
    conversations: uniqueById(pages.flatMap((page) => page.items)),
    isLoading: result.isLoading,
    error: result.error as Error | undefined,
    retry: () => void result.mutate(),
    hasMore: Boolean(pages.at(-1)?.nextCursor),
    isLoadingMore: pages.length > 0 && pages.length < result.size,
    loadMore: () => void result.setSize((size) => size + 1),
  }
}

export function useConversation(id: string) {
  const refreshInterval = useRefreshInterval()
  const result = useSWR(`/api/inbox/conversations/${id}`, request<ConversationItem>, { refreshInterval })
  useInboxChanges(({ conversationIds }) => {
    if (conversationIds.length === 0 || conversationIds.includes(id)) void result.mutate()
  })
  return result
}

/** Oldest first, ready to show. */
export function useMessages(conversationId: string) {
  const refreshInterval = useRefreshInterval()
  const result = useSWRInfinite(
    (_index: number, previous: Page<MessageItem> | null) => {
      if (previous && !previous.nextCursor) return null
      const base = `/api/inbox/conversations/${conversationId}/messages`
      return previous?.nextCursor ? `${base}?cursor=${previous.nextCursor}` : base
    },
    request<Page<MessageItem>>,
    { refreshInterval, revalidateFirstPage: true }
  )
  useInboxChanges(({ conversationIds }) => {
    if (conversationIds.length === 0 || conversationIds.includes(conversationId)) void result.mutate()
  })

  const pages = result.data ?? []
  return {
    messages: uniqueById(pages.flatMap((page) => page.items)).reverse(),
    isLoading: result.isLoading,
    error: result.error as Error | undefined,
    refresh: () => result.mutate(),
    hasMore: Boolean(pages.at(-1)?.nextCursor),
    isLoadingMore: pages.length > 0 && pages.length < result.size,
    loadMore: () => void result.setSize((size) => size + 1),
  }
}

export function useTeammates() {
  return useSWR("/api/inbox/teammates", request<Teammate[]>, { revalidateOnFocus: false })
}

export function useChatEvents(conversationId: string) {
  const result = useSWR(`/api/inbox/conversations/${conversationId}/events`, request<ChatEvent[]>, {
    refreshInterval: useRefreshInterval(),
  })
  useInboxChanges(({ conversationIds }) => {
    if (conversationIds.length === 0 || conversationIds.includes(conversationId)) void result.mutate()
  })
  return result
}

type Members = { each: (callback: (member: { id: string; info: { name: string } }) => void) => void }

/** Teammates who have the same chat open right now, so two people don't answer the same customer. */
export function useOtherViewers(conversationId: string, ownId: string): Person[] {
  const { client } = useRealtime()
  const [viewers, setViewers] = useState<Person[]>([])

  useEffect(() => {
    if (!client) return
    const name = `${VIEWING_CHANNEL_PREFIX}${conversationId}`
    const channel = client.subscribe(name)
    const update = () => {
      const people: Person[] = []
      ;(channel as unknown as { members: Members }).members.each((member) => {
        if (member.id !== ownId) people.push({ id: member.id, name: member.info.name })
      })
      setViewers(people)
    }
    for (const event of ["pusher:subscription_succeeded", "pusher:member_added", "pusher:member_removed"]) {
      channel.bind(event, update)
    }
    return () => {
      client.unsubscribe(name)
      setViewers([])
    }
  }, [client, conversationId, ownId])

  return viewers
}
