"use client"

import { ArchiveIcon, ArchiveRestoreIcon, ChevronLeftIcon, EyeIcon, InfoIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { PersonAvatar } from "@/components/shared/person-avatar"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { sendJson } from "@/lib/fetcher"
import { formatPhone } from "@/lib/phone"

import { useNumberLabel, useOtherViewers } from "../hooks"
import type { ConversationItem } from "../types"
import type { InboxUser } from "./inbox-screen"

type ThreadHeaderProps = {
  conversationId: string
  conversation: ConversationItem | undefined
  user: InboxUser
  onBack: () => void
  onChanged: (conversation: ConversationItem) => void
  onOpenDetails: () => void
}

export function ThreadHeader({ conversationId, conversation, user, onBack, onChanged, onOpenDetails }: ThreadHeaderProps) {
  const viewers = useOtherViewers(conversationId, user.id)
  const numberLabel = useNumberLabel()
  const via = conversation ? numberLabel(conversation.numberId) : null
  const [pending, setPending] = useState(false)
  const isClosed = conversation?.status === "closed"

  async function setStatus(status: "open" | "closed") {
    if (pending) return
    setPending(true)
    try {
      onChanged(await sendJson<ConversationItem>(`/api/inbox/conversations/${conversationId}`, "PATCH", { status }))
      if (status === "closed") {
        toast("Chat closed. It opens again when the customer writes.", {
          action: { label: "Undo", onClick: () => void setStatus("open") },
        })
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The chat could not be changed. Try again.")
    } finally {
      setPending(false)
    }
  }

  return (
    <header className="flex items-center gap-3 border-b bg-card px-3 py-2">
      <Button variant="ghost" size="icon-lg" aria-label="Back to chats" className="md:hidden" onClick={onBack}>
        <ChevronLeftIcon />
      </Button>
      {conversation ? (
        <>
          <PersonAvatar name={conversation.name || conversation.whatsappName} photo={conversation.photo} className="size-10" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-semibold">{conversation.title}</h2>
            {viewers.length > 0 ? (
              <p role="status" className="flex items-center gap-1 truncate text-sm font-medium text-link">
                <EyeIcon className="size-3.5 shrink-0" />
                {viewers.map((viewer) => viewer.name).join(", ")} {viewers.length === 1 ? "is" : "are"} here too
              </p>
            ) : (
              <p className="truncate text-sm text-muted-foreground">
                {conversation.phone ? formatPhone(conversation.phone) : "WhatsApp hides this number"}
                {via ? ` · On ${via}` : null}
              </p>
            )}
          </div>
          <Button variant="outline" onClick={() => void setStatus(isClosed ? "open" : "closed")} aria-disabled={pending}>
            {pending ? <Spinner /> : isClosed ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
            <span className="max-sm:sr-only">{isClosed ? "Reopen chat" : "Close chat"}</span>
          </Button>
          <Button variant="ghost" size="icon-lg" aria-label="Contact details" className="xl:hidden" onClick={onOpenDetails}>
            <InfoIcon />
          </Button>
        </>
      ) : (
        <>
          <Skeleton className="size-10 rounded-full" />
          <Skeleton className="h-5 w-40" />
        </>
      )}
    </header>
  )
}
