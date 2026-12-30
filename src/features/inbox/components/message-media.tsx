"use client"

import { DownloadIcon, FileTextIcon, ImageOffIcon, PlayIcon } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { formatDuration, formatFileSize } from "@/lib/format"
import { cn } from "@/lib/utils"

import type { MessageItem } from "../types"

export function MessageMediaView({ message }: { message: MessageItem }) {
  const { media, type, status } = message
  if (!media) return null
  const url = `/api/inbox/messages/${message.id}/media`

  // Our own file reaches WhatsApp first; there is nothing to fetch before that.
  if (status === "pending" || status === "failed" || type === "document") {
    return <FileCard message={message} href={status === "pending" || status === "failed" ? null : url} />
  }
  if (type === "image" || type === "sticker") return <Photo message={message} url={url} />
  return <Playable message={message} url={url} />
}

export function FileCard({ message, href }: { message: Pick<MessageItem, "media" | "type">; href: string | null }) {
  const media = message.media
  const details = [
    media?.fileName.includes(".") ? media.fileName.split(".").pop()?.toUpperCase() : null,
    media?.size ? formatFileSize(media.size) : null,
  ].filter(Boolean)
  const content = (
    <>
      <FileTextIcon className="size-8 shrink-0 opacity-80" />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-medium wrap-anywhere">{media?.fileName || "File"}</span>
        <span className="text-xs">{details.join(" · ")}</span>
      </span>
      {href ? <DownloadIcon className="size-5 shrink-0" /> : null}
    </>
  )
  const look = "mb-1 flex w-64 max-w-full items-center gap-2 rounded-lg bg-(--bubble-inset) p-2"
  return href ? (
    <a href={href} download={media?.fileName || true} className={look}>
      {content}
      <span className="sr-only">Download</span>
    </a>
  ) : (
    <div className={look}>{content}</div>
  )
}

function Unavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="mb-1 flex w-64 max-w-full items-center gap-2 rounded-lg bg-(--bubble-inset) p-3 text-sm">
      <ImageOffIcon className="size-5 shrink-0 opacity-80" />
      <span className="flex-1">Could not load. WhatsApp may no longer have it.</span>
      <button type="button" onClick={onRetry} className="font-medium underline underline-offset-2">
        Try again
      </button>
    </div>
  )
}

function Photo({ message, url }: { message: MessageItem; url: string }) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const [open, setOpen] = useState(false)
  const isSticker = message.type === "sticker"
  const width = message.media?.width || 4
  const height = message.media?.height || 3
  const source = attempt ? `${url}?attempt=${attempt}` : url
  const label = isSticker ? "Sticker" : message.body ? `Photo: ${message.body}` : "Photo"

  if (state === "failed") {
    return (
      <Unavailable
        onRetry={() => {
          setAttempt(attempt + 1)
          setState("loading")
        }}
      />
    )
  }

  // The size is known before the photo is, so nothing jumps when it arrives.
  const box = {
    aspectRatio: `${width} / ${height}`,
    width: isSticker ? "8rem" : `min(18rem, ${(20 * width) / height}rem)`,
  }
  // The photo comes through our own login-protected route, which the image optimizer can't fetch from.
  /* eslint-disable @next/next/no-img-element */
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={state !== "ready"}
        aria-label={`Open ${label.toLowerCase()}`}
        style={box}
        className={cn("relative mb-1 block max-w-full overflow-hidden rounded-lg", state === "loading" && "bg-(--bubble-inset)")}
      >
        {state === "loading" ? <Spinner className="absolute inset-0 m-auto" /> : null}
        <img
          src={source}
          alt={label}
          loading="lazy"
          decoding="async"
          onLoad={() => setState("ready")}
          onError={() => setState("failed")}
          className={cn("size-full object-cover transition-opacity duration-200", state === "loading" && "opacity-0")}
        />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[min(95vw,64rem)] sm:max-w-[min(95vw,64rem)]">
          <DialogTitle>{isSticker ? "Sticker" : "Photo"}</DialogTitle>
          <DialogDescription className={message.body ? undefined : "sr-only"}>{message.body || "Full size"}</DialogDescription>
          <img src={source} alt={label} className="max-h-[75dvh] w-full object-contain" />
          <Button asChild variant="outline" className="justify-self-start">
            <a href={source} download={message.media?.fileName || `photo-${message.id}.jpg`}>
              <DownloadIcon />
              Download
            </a>
          </Button>
        </DialogContent>
      </Dialog>
    </>
  )
  /* eslint-enable @next/next/no-img-element */
}

/** Voice messages and videos load when someone presses play, not when the chat opens. */
function Playable({ message, url }: { message: MessageItem; url: string }) {
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle")
  const [source, setSource] = useState<string | null>(null)
  const isVideo = message.type === "video"

  useEffect(() => () => void (source && URL.revokeObjectURL(source)), [source])

  async function load() {
    if (state === "loading") return
    setState("loading")
    try {
      const response = await fetch(url)
      if (!response.ok) throw new Error()
      setSource(URL.createObjectURL(await response.blob()))
      setState("idle")
    } catch {
      setState("failed")
    }
  }

  if (state === "failed") return <Unavailable onRetry={() => void load()} />
  if (source && isVideo) return <video src={source} controls autoPlay playsInline className="mb-1 max-h-80 max-w-full rounded-lg" />
  if (source) return <audio src={source} controls autoPlay className="mb-1 w-64 max-w-full" />

  const { seconds, size } = message.media ?? {}
  return (
    <button type="button" onClick={() => void load()} className="mb-1 flex w-56 max-w-full items-center gap-3 rounded-lg bg-(--bubble-inset) p-2 text-left">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-current/15">
        {state === "loading" ? <Spinner /> : <PlayIcon className="size-4 fill-current" />}
      </span>
      <span>
        <span className="block font-medium">{isVideo ? "Video" : "Voice message"}</span>
        <span className="text-xs tabular-nums">
          {seconds ? formatDuration(seconds) : size ? formatFileSize(size) : "Press to play"}
        </span>
      </span>
    </button>
  )
}
