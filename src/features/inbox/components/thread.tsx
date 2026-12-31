"use client"

import { ArrowDownIcon, UploadIcon } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Spinner } from "@/components/ui/spinner"
import { dayKey, formatDayHeading } from "@/lib/format"
import { canSeeInbox } from "@/lib/inbox-access"
import { RequestError, sendJson } from "@/lib/fetcher"

import { useConversation, useMessages } from "../hooks"
import { discard, useOutbox } from "../outbox"
import type { ConversationItem, MessageItem, ReadMark } from "../types"
import { Composer, type ComposerHandle } from "./composer"
import { ContactPanel } from "./contact-panel"
import type { InboxUser } from "./inbox-screen"
import { ThreadSkeleton } from "./inbox-skeleton"
import { MessageRow } from "./message-row"
import { OutboxRow } from "./outbox-row"
import { ThreadHeader } from "./thread-header"

type ThreadProps = { conversationId: string; user: InboxUser; onClose: () => void }

/** Tells the server which customer messages this teammate has really had on screen. */
function useReportRead(conversationId: string, userId: string, messages: MessageItem[]) {
  const reported = useRef(new Set<string>())

  useEffect(() => {
    function report() {
      // A tab in the background, or a window behind another one, has not been read by anyone.
      if (document.visibilityState !== "visible" || !document.hasFocus()) return
      const ids = messages
        .filter(
          (message) =>
            message.direction === "in" &&
            !reported.current.has(message.id) &&
            !message.readBy.some((mark) => mark.id === userId)
        )
        .map((message) => message.id)
      if (ids.length === 0) return
      ids.forEach((id) => reported.current.add(id))
      sendJson(`/api/inbox/conversations/${conversationId}/read`, "POST", { messageIds: ids.slice(-500) }).catch(() => {
        // Try again with the next refresh.
        ids.forEach((id) => reported.current.delete(id))
      })
    }

    report()
    window.addEventListener("focus", report)
    document.addEventListener("visibilitychange", report)
    return () => {
      window.removeEventListener("focus", report)
      document.removeEventListener("visibilitychange", report)
    }
  }, [conversationId, userId, messages])
}

/** Puts each teammate under the newest message they have read, instead of under every single one. */
function getReadMarks(messages: MessageItem[]): Map<string, ReadMark[]> {
  const latest = new Map<string, { messageId: string; mark: ReadMark }>()
  for (const message of messages) {
    for (const mark of message.readBy) latest.set(mark.id, { messageId: message.id, mark })
  }
  const marks = new Map<string, ReadMark[]>()
  for (const { messageId, mark } of latest.values()) marks.set(messageId, [...(marks.get(messageId) ?? []), mark])
  return marks
}

export function Thread({ conversationId, user, onClose }: ThreadProps) {
  const { data: conversation, error: conversationError, mutate } = useConversation(conversationId)
  const { messages, isLoading, error, refresh, hasMore, isLoadingMore, loadMore } = useMessages(conversationId)
  const outbox = useOutbox(conversationId)
  const [replyTo, setReplyTo] = useState<MessageItem | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [isAway, setIsAway] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const older = useRef<HTMLDivElement>(null)
  const composer = useRef<ComposerHandle>(null)

  useReportRead(conversationId, user.id, messages)

  // Where the unread messages began when the chat was opened. Stays put while they are being marked as read.
  const [firstUnreadId, setFirstUnreadId] = useState<string | null | undefined>(undefined)
  if (firstUnreadId === undefined && conversation && !isLoading && !error) {
    const inbound = messages.filter((message) => message.direction === "in")
    const unread = inbound.slice(-conversation.unreadCount).filter((message) => message.readBy.length === 0)
    setFirstUnreadId(conversation.unreadCount > 0 ? (unread[0]?.id ?? null) : null)
  }

  // A message leaves the outbox once the server's copy is on screen.
  const known = useMemo(() => new Set(messages.map((message) => message.clientId)), [messages])
  const waiting = outbox.filter((item) => !known.has(item.clientId))
  useEffect(() => {
    outbox.filter((item) => known.has(item.clientId)).forEach((item) => discard(item.clientId))
  }, [outbox, known])

  useEffect(() => {
    const marker = older.current
    if (!marker || !hasMore || isLoadingMore) return
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && loadMore(), {
      root: scroller.current,
      rootMargin: "600px 0px 0px",
    })
    observer.observe(marker)
    return () => observer.disconnect()
  }, [hasMore, isLoadingMore, loadMore])

  const toLatest = () => scroller.current?.scrollTo({ top: 0, behavior: "smooth" })
  const readMarks = useMemo(() => getReadMarks(messages), [messages])

  function onChanged(next: ConversationItem) {
    void mutate(next, { revalidate: false })
    // Handed over to a team this teammate is not in.
    if (!canSeeInbox(user, next.category)) onClose()
  }

  // Someone else can move a chat out of reach while it is open.
  const isOutOfReach = conversationError instanceof RequestError && conversationError.status === 403
  if (conversationError && (!conversation || isOutOfReach)) {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyTitle>This chat could not open</EmptyTitle>
          <EmptyDescription>{conversationError.message}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row justify-center">
          <Button variant="outline" onClick={() => void mutate()}>
            Try again
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Back to chats
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  return (
    <div className="flex h-full min-w-0">
      <div
        className="relative flex min-w-0 flex-1 flex-col"
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return
          event.preventDefault()
          setIsDragging(true)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          setIsDragging(false)
          const file = event.dataTransfer.files[0]
          if (file) composer.current?.attach(file)
        }}
      >
        <ThreadHeader
          conversation={conversation}
          user={user}
          conversationId={conversationId}
          onBack={onClose}
          onChanged={onChanged}
          onOpenDetails={() => setDetailsOpen(true)}
        />

        {isLoading ? (
          <ThreadSkeleton />
        ) : error && messages.length === 0 ? (
          <Empty className="flex-1">
            <EmptyHeader>
              <EmptyTitle>Messages could not load</EmptyTitle>
              <EmptyDescription>{error.message}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => void refresh()}>
                Try again
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div
            ref={scroller}
            onScroll={(event) => setIsAway(event.currentTarget.scrollTop < -300)}
            // Reversed, so the newest message stays in view and older ones load above without a jump.
            className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain"
          >
            <div role="log" aria-label="Messages" className="flex flex-col px-3 py-4 md:px-6">
              <div ref={older} className="flex h-8 items-center justify-center">
                {isLoadingMore ? <Spinner aria-label="Loading older messages" /> : null}
              </div>
              {messages.length === 0 && waiting.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">No messages yet. Write the first one.</p>
              ) : null}
              {messages.map((message, index) => {
                const previous = messages[index - 1]
                const isNewDay = !previous || dayKey(new Date(previous.sentAt)) !== dayKey(new Date(message.sentAt))
                return (
                  <div key={message.id} className="contents">
                    {isNewDay ? (
                      <p className="mx-auto my-3 rounded-full bg-secondary px-3 py-1 text-xs font-medium text-muted-foreground">
                        {formatDayHeading(message.sentAt)}
                      </p>
                    ) : null}
                    {message.id === firstUnreadId ? (
                      <p className="my-3 flex items-center gap-3 text-xs font-medium text-link before:h-px before:flex-1 before:bg-primary/30 after:h-px after:flex-1 after:bg-primary/30">
                        New messages
                      </p>
                    ) : null}
                    <MessageRow
                      message={message}
                      readMarks={readMarks.get(message.id)}
                      isFollowUp={
                        !isNewDay &&
                        previous?.direction === message.direction &&
                        previous?.sentBy?.id === message.sentBy?.id &&
                        !readMarks.has(previous.id)
                      }
                      onReply={setReplyTo}
                      onReplyReady={() => composer.current?.focus()}
                      onRetried={() => void refresh()}
                    />
                  </div>
                )
              })}
              {waiting.map((item) => (
                <OutboxRow key={item.clientId} item={item} onSent={() => void refresh()} />
              ))}
            </div>
          </div>
        )}

        {isAway ? (
          <Button
            variant="outline"
            size="icon-lg"
            aria-label="Go to the newest message"
            onClick={toLatest}
            className="absolute right-4 bottom-28 rounded-full bg-popover shadow-md"
          >
            <ArrowDownIcon />
          </Button>
        ) : null}

        <Composer
          ref={composer}
          conversationId={conversationId}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          onSent={() => {
            toLatest()
            void refresh()
          }}
        />

        {isDragging ? (
          <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary bg-background/90 font-medium text-link">
            <UploadIcon className="size-5" />
            Drop the file to attach it
          </div>
        ) : null}
      </div>

      <aside aria-label="Contact" className="hidden w-80 shrink-0 overflow-y-auto border-l bg-card xl:block">
        {conversation ? (
          <ContactPanel conversation={conversation} onChanged={onChanged} />
        ) : null}
      </aside>
      <Sheet open={detailsOpen} onOpenChange={setDetailsOpen}>
        <SheetContent className="overflow-y-auto">
          <SheetHeader className="sr-only">
            <SheetTitle>Contact</SheetTitle>
          </SheetHeader>
          {conversation ? (
            <ContactPanel conversation={conversation} onChanged={onChanged} />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  )
}
