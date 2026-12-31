"use client"

import { usePathname } from "next/navigation"
import { memo } from "react"

import { PersonAvatar } from "@/components/shared/person-avatar"
import { formatListTime } from "@/lib/format"
import { cn } from "@/lib/utils"

import { getPreview } from "../message-preview"
import type { ConversationItem } from "../types"
import { StatusTicks } from "./status-ticks"

type ConversationRowProps = {
  conversation: ConversationItem
  /** Their number, and where the chat is when the list does not already say so. */
  note: string | null
  isOpen: boolean
  onOpen: (id: string) => void
}

export const ConversationRow = memo(function ConversationRow({ conversation, note, isOpen, onOpen }: ConversationRowProps) {
  const { title, lastMessage, lastMessageAt, unreadCount, assignedTo } = conversation
  const preview = lastMessage ? getPreview(lastMessage) : null
  const pathname = usePathname()
  const isUnread = unreadCount > 0

  return (
    <a
      href={`${pathname}?chat=${conversation.id}`}
      aria-current={isOpen ? "true" : undefined}
      onClick={(event) => {
        // Let the browser handle opening in a new tab.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
        event.preventDefault()
        onOpen(conversation.id)
      }}
      className={cn(
        "flex items-center gap-3 rounded-xl p-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        isOpen ? "bg-secondary" : "hover:bg-muted active:bg-secondary"
      )}
    >
      <PersonAvatar name={conversation.name || conversation.whatsappName} photo={conversation.photo} className="size-11" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline gap-2">
          <span className={cn("min-w-0 flex-1 truncate", isUnread ? "font-semibold" : "font-medium")}>{title}</span>
          {lastMessageAt ? (
            <time
              dateTime={lastMessageAt}
              className={cn("shrink-0 text-xs", isUnread ? "font-medium text-foreground" : "text-muted-foreground")}
            >
              {formatListTime(lastMessageAt)}
            </time>
          ) : null}
        </span>
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {lastMessage?.direction === "out" ? <StatusTicks status={lastMessage.status} /> : null}
          {preview?.icon ? <preview.icon className="size-3.5 shrink-0" /> : null}
          <span className={cn("min-w-0 flex-1 truncate", isUnread && "text-foreground")}>
            {lastMessage?.sentByName ? `${lastMessage.sentByName.split(" ")[0]}: ` : null}
            {preview?.text ?? "No messages yet"}
          </span>
          {assignedTo ? (
            <span className="max-w-20 shrink-0 truncate rounded-full bg-secondary px-2 text-xs/5">
              <span className="sr-only">Assigned to </span>
              {assignedTo.name.split(" ")[0]}
            </span>
          ) : null}
          {isUnread ? (
            <span className="min-w-5 shrink-0 rounded-full bg-primary px-1.5 text-center text-xs/5 font-medium text-primary-foreground tabular-nums">
              {unreadCount > 99 ? "99+" : unreadCount}
              <span className="sr-only"> unread</span>
            </span>
          ) : null}
        </span>
        {note ? <span className="truncate text-xs text-muted-foreground tabular-nums">{note}</span> : null}
      </span>
    </a>
  )
})
