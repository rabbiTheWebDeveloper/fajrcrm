"use client"

import { InboxIcon, MessageCirclePlusIcon, SearchIcon, SearchXIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { inboxLabels, type InboxView } from "@/config/crm"
import { useInboxSummary } from "@/hooks/use-inbox-summary"
import { formatPhone, isCompletePhone, normalizePhone } from "@/lib/phone"
import { cn } from "@/lib/utils"

import { useConversations, useDebounced, useNumberLabel } from "../hooks"
import type { ConversationItem, InboxFilter } from "../types"
import { ConversationRow } from "./conversation-row"
import { ConversationListSkeleton } from "./inbox-skeleton"
import { InboxSwitcher } from "./inbox-switcher"

const filters: { value: InboxFilter; label: string; empty: string }[] = [
  { value: "all", label: "All", empty: "New WhatsApp messages show up here." },
  { value: "unread", label: "Unread", empty: "Every message has been read." },
  { value: "waiting", label: "To answer", empty: "Every customer has an answer." },
  { value: "mine", label: "Mine", empty: "Chats assigned to you show up here." },
  { value: "closed", label: "Closed", empty: "Chats you close move here." },
]

const MOVE_HINT = "Open a chat, then pick this inbox in its contact details to move it here."

const emptyInbox: Record<InboxView, string> = {
  "new-sales": MOVE_HINT,
  "after-sales": MOVE_HINT,
  "teacher-development": MOVE_HINT,
  unsorted: "Every chat is in an inbox.",
}

/** Not a possible instance name: those have no spaces at the start. */
const ALL_NUMBERS = " all"

type ConversationListProps = {
  view: InboxView | null
  /** The ones this teammate may open. */
  inboxes: InboxView[]
  openId: string | null
  onOpen: (id: string) => void
  /** Opens the form for a new chat, with this number filled in. */
  onNewChat: (phone: string) => void
  canManageNumbers: boolean
}

export function ConversationList({ view, inboxes, openId, onOpen, onNewChat, canManageNumbers }: ConversationListProps) {
  const [filter, setFilter] = useState<InboxFilter>("all")
  const [query, setQuery] = useState("")
  const search = useDebounced(query.trim())
  const { data: summary } = useInboxSummary()
  const numbers = summary?.numbers ?? []
  const [picked, setPicked] = useState<string | null>(null)
  // A number that was removed meanwhile no longer filters anything.
  const numberId = numbers.some((number) => number.id === picked) ? picked : null
  const numberLabel = useNumberLabel()
  const list = useConversations(view, filter, search, numberId)
  const active = filters.find((item) => item.value === filter) ?? filters[0]
  const typed = normalizePhone(search)
  const searchedPhone = typed && isCompletePhone(typed) ? typed : null
  const unread = view ? summary?.unreadByInbox[view] : summary?.unreadChats

  function getNote({ category, numberId: chatNumberId, title, phone }: ConversationItem): string {
    // Search looks beyond this inbox, so there the inbox is worth saying even inside one.
    const inbox = category && inboxes.length > 1 && (search || !view) ? inboxLabels[category] : null
    const via = numberId && !search ? null : numberLabel(chatNumberId)
    const number = phone && formatPhone(phone)
    return [number === title ? null : number, inbox, via ? `On ${via}` : null].filter(Boolean).join(" · ")
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-col gap-2 border-b p-3">
        <div className="flex items-center justify-between gap-2">
          <InboxSwitcher view={view} inboxes={inboxes} />
          <Button className="shrink-0" onClick={() => onNewChat("")}>
            <MessageCirclePlusIcon />
            New chat
          </Button>
        </div>
        <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="text"
              inputMode="search"
              enterKeyHint="search"
              aria-label="Search all chats by name or number"
              placeholder="Name or number"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => event.key === "Escape" && setQuery("")}
              className="h-9 pr-9 pl-8"
            />
            {query ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Clear search"
                className="absolute top-1 right-1"
                onClick={() => setQuery("")}
              >
                <XIcon />
              </Button>
            ) : null}
        </div>
        {search ? null : (
          <div role="group" aria-label="Show" className="-mx-1 flex gap-0.5 overflow-x-auto px-1 [scrollbar-width:none]">
            {filters.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={item.value === filter}
                onClick={() => setFilter(item.value)}
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-1.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  item.value === filter
                    ? "bg-primary font-medium text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted active:bg-secondary"
                )}
              >
                {item.label}
                {item.value === "unread" && unread ? (
                  <span className="tabular-nums"> {unread}</span>
                ) : null}
              </button>
            ))}
          </div>
        )}
        {!search && numbers.length > 1 ? (
          <Select value={numberId ?? ALL_NUMBERS} onValueChange={(value) => setPicked(value === ALL_NUMBERS ? null : value)}>
            <SelectTrigger aria-label="WhatsApp number" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_NUMBERS}>All numbers</SelectItem>
              {numbers.map((number) => (
                <SelectItem key={number.id} value={number.id}>
                  {number.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {list.isLoading ? (
          <ConversationListSkeleton />
        ) : list.error && list.conversations.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Chats could not load</EmptyTitle>
              <EmptyDescription>{list.error.message}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={list.retry}>
                Try again
              </Button>
            </EmptyContent>
          </Empty>
        ) : list.conversations.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">{search ? <SearchXIcon /> : <InboxIcon />}</EmptyMedia>
              <EmptyTitle>{search ? `Nothing found for “${search}”` : "No chats here"}</EmptyTitle>
              <EmptyDescription>
                {search ? "Search looks at names, numbers and emails." : filter === "all" && view ? emptyInbox[view] : active.empty}
              </EmptyDescription>
            </EmptyHeader>
            {searchedPhone ? (
              <EmptyContent>
                <Button onClick={() => onNewChat(`+${searchedPhone}`)}>
                  <MessageCirclePlusIcon />
                  Message {formatPhone(searchedPhone)}
                </Button>
              </EmptyContent>
            ) : null}
            {!search && filter === "all" && !view && canManageNumbers && summary && !summary.imported ? (
              <EmptyContent>
                <Button asChild variant="outline">
                  <Link href="/super-admin/whatsapp">{numbers.length > 0 ? "Import old chats" : "Connect WhatsApp"}</Link>
                </Button>
              </EmptyContent>
            ) : null}
          </Empty>
        ) : (
          <>
            <ul className="p-2">
              {list.conversations.map((conversation) => (
                <li key={conversation.id}>
                  <ConversationRow
                    conversation={conversation}
                    note={getNote(conversation)}
                    isOpen={conversation.id === openId}
                    onOpen={onOpen}
                  />
                </li>
              ))}
            </ul>
            {list.hasMore ? <LoadMore busy={list.isLoadingMore} onVisible={list.loadMore} /> : null}
          </>
        )}
      </div>
    </div>
  )
}

function LoadMore({ busy, onVisible }: { busy: boolean; onVisible: () => void }) {
  const ref = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const button = ref.current
    if (!button || busy) return
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && onVisible(), { rootMargin: "400px" })
    observer.observe(button)
    return () => observer.disconnect()
  }, [busy, onVisible])

  return (
    <div className="flex justify-center pb-4">
      <Button ref={ref} variant="ghost" onClick={onVisible}>
        {busy ? <Spinner /> : null}
        Load more
      </Button>
    </div>
  )
}
