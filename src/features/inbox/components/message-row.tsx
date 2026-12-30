"use client"

import { ChevronDownIcon, CopyIcon, EyeIcon, InfoIcon, LockIcon, ReplyIcon } from "lucide-react"
import { memo, useRef, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import { sendJson } from "@/lib/fetcher"
import { formatDateTime, formatTime } from "@/lib/format"
import { cn } from "@/lib/utils"

import { getPreview } from "../message-preview"
import type { MessageItem, MessageType, ReadMark } from "../types"
import { MessageMediaView } from "./message-media"
import { MessageText } from "./message-text"
import { StatusTicks, statusLabels } from "./status-ticks"

type MessageRowProps = {
  message: MessageItem
  readMarks?: ReadMark[]
  isFollowUp: boolean
  onReply: (message: MessageItem) => void
  /** Moves the cursor to the text field, once the menu has let go of the focus. */
  onReplyReady: () => void
  onRetried: () => void
}

/** Teammates see who wrote an answer; "from the phone" means it was not written in the CRM. */
const senderOf = (message: MessageItem) => message.sentBy?.name ?? "From the phone"

export const MessageRow = memo(function MessageRow({
  message,
  readMarks,
  isFollowUp,
  onReply,
  onReplyReady,
  onRetried,
}: MessageRowProps) {
  if (message.direction === "note") return <NoteRow message={message} />
  const isOwn = message.direction === "out"

  return (
    <div className={cn("group flex flex-col", isOwn ? "items-end" : "items-start", isFollowUp ? "mt-0.5" : "mt-3")}>
      {isOwn && !isFollowUp ? (
        <p className="mb-0.5 px-3 text-xs text-muted-foreground">{senderOf(message)}</p>
      ) : null}
      <div className={cn("flex max-w-[85%] items-center gap-1 md:max-w-[70%]", isOwn && "flex-row-reverse")}>
        <Bubble message={message} isOwn={isOwn} />
        {message.deleted ? null : <MessageMenu message={message} onReply={onReply} onReplyReady={onReplyReady} />}
      </div>
      {message.reactions.length > 0 ? (
        <p className="z-1 -mt-1.5 rounded-full border bg-popover px-1.5 text-sm">
          <span className="sr-only">Reactions: </span>
          {message.reactions.join(" ")}
        </p>
      ) : null}
      {message.status === "failed" ? <Failure message={message} onRetried={onRetried} /> : null}
      {readMarks ? (
        <p className="mt-1 flex items-center gap-1 px-3 text-xs text-muted-foreground">
          <EyeIcon className="size-3.5 shrink-0" />
          Read by {readMarks.map((mark) => `${mark.name}, ${formatDateTime(mark.at)}`).join(" · ")}
        </p>
      ) : null}
    </div>
  )
})

export function Quote({ type, body, onPrimary }: { type: MessageType; body: string; onPrimary: boolean }) {
  const preview = getPreview({ type, body })
  return (
    <p
      className={cn(
        "mb-1 flex items-center gap-1.5 border-l-2 pl-2 text-sm",
        onPrimary ? "border-primary-foreground/60" : "border-primary/50 text-muted-foreground"
      )}
    >
      {preview.icon ? <preview.icon className="size-3.5 shrink-0" /> : null}
      <span className="line-clamp-2 min-w-0 wrap-anywhere">{preview.text}</span>
    </p>
  )
}

function Bubble({ message, isOwn }: { message: MessageItem; isOwn: boolean }) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-2xl px-3 py-2",
        // Cards inside a bubble are a shade darker than it, so text on them stays readable.
        isOwn
          ? "bg-primary text-primary-foreground [--bubble-inset:rgb(0_0_0/0.18)]"
          : "bg-card text-card-foreground [--bubble-inset:var(--secondary)]"
      )}
    >
      {message.quoted ? <Quote {...message.quoted} onPrimary={isOwn} /> : null}
      {message.deleted ? (
        <p className="italic">This message was deleted</p>
      ) : (
        <>
          {message.media ? <MessageMediaView message={message} /> : null}
          {message.type === "unsupported" ? (
            <p className="italic">This kind of message only shows on the phone</p>
          ) : message.body ? (
            <MessageText text={message.body} />
          ) : null}
        </>
      )}
      <p className={cn("mt-0.5 flex items-center justify-end gap-1 text-xs", !isOwn && "text-muted-foreground")}>
        {message.edited && !message.deleted ? <span>Edited</span> : null}
        <time dateTime={message.sentAt}>{formatTime(message.sentAt)}</time>
        {isOwn && !message.deleted ? <StatusTicks status={message.status} onPrimary /> : null}
      </p>
    </div>
  )
}

function NoteRow({ message }: { message: MessageItem }) {
  return (
    <div className="mx-auto mt-3 w-full max-w-lg rounded-xl bg-chart-3/15 px-3 py-2">
      <p className="mb-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
        <LockIcon className="size-3.5" />
        <span className="font-medium text-foreground">{message.sentBy?.name}</span>
        <span>Note for the team</span>
        <time dateTime={message.sentAt} className="ml-auto">
          {formatTime(message.sentAt)}
        </time>
      </p>
      <MessageText text={message.body} />
    </div>
  )
}

function Failure({ message, onRetried }: { message: MessageItem; onRetried: () => void }) {
  const [pending, setPending] = useState(false)

  async function retry() {
    if (pending) return
    setPending(true)
    try {
      await sendJson(`/api/inbox/messages/${message.id}/retry`, "POST")
      onRetried()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The message could not be sent. Try again.")
    } finally {
      setPending(false)
    }
  }

  return (
    <div role="alert" className="mt-1 flex items-center gap-2 px-3 text-sm text-destructive">
      <span>Not sent. {message.error}</span>
      {message.type === "text" ? (
        <Button variant="outline" size="sm" onClick={() => void retry()} aria-disabled={pending}>
          {pending ? <Spinner /> : null}
          Send again
        </Button>
      ) : null}
    </div>
  )
}

type MessageMenuProps = Pick<MessageRowProps, "message" | "onReply" | "onReplyReady">

function MessageMenu({ message, onReply, onReplyReady }: MessageMenuProps) {
  const [infoOpen, setInfoOpen] = useState(false)
  const isReplying = useRef(false)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Message options"
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-60"
          >
            <ChevronDownIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align={message.direction === "out" ? "end" : "start"}
          onCloseAutoFocus={(event) => {
            if (!isReplying.current) return
            isReplying.current = false
            event.preventDefault()
            onReplyReady()
          }}
        >
          {message.status !== "failed" && message.status !== "pending" ? (
            <DropdownMenuItem
              onSelect={() => {
                isReplying.current = true
                onReply(message)
              }}
            >
              <ReplyIcon />
              Reply
            </DropdownMenuItem>
          ) : null}
          {message.body ? (
            <DropdownMenuItem
              onSelect={() =>
                navigator.clipboard.writeText(message.body).then(
                  () => toast("Text copied"),
                  () => toast.error("The browser did not allow copying.")
                )
              }
            >
              <CopyIcon />
              Copy text
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={() => setInfoOpen(true)}>
            <InfoIcon />
            {message.direction === "in" ? "Who read this" : "Message info"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={infoOpen} onOpenChange={setInfoOpen}>
        <DialogContent>
          <MessageInfo message={message} />
        </DialogContent>
      </Dialog>
    </>
  )
}

function MessageInfo({ message }: { message: MessageItem }) {
  if (message.direction === "in") {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Who read this</DialogTitle>
          <DialogDescription>Received {formatDateTime(message.sentAt)}</DialogDescription>
        </DialogHeader>
        {message.readBy.length === 0 ? (
          <p className="text-sm">Nobody has read this in the CRM yet.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {message.readBy.map((mark) => (
              <li key={mark.id} className="flex justify-between gap-4 py-2 text-sm">
                <span className="font-medium">{mark.name}</span>
                <time dateTime={mark.at} className="text-muted-foreground">
                  {formatDateTime(mark.at)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </>
    )
  }

  const rows = [
    ["Sent by", message.sentBy?.name ?? "The phone or another app"],
    ["Time", formatDateTime(message.sentAt)],
    ["Status", message.status ? statusLabels[message.status] : "Unknown"],
  ]
  return (
    <>
      <DialogHeader>
        <DialogTitle>Message info</DialogTitle>
        <DialogDescription className="sr-only">Who sent this message and how far it got</DialogDescription>
      </DialogHeader>
      <dl className="flex flex-col divide-y text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}
