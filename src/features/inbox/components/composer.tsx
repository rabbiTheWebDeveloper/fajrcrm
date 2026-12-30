"use client"

import { FileTextIcon, LockIcon, MicIcon, PaperclipIcon, SendHorizontalIcon, Trash2Icon, XIcon } from "lucide-react"
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { formatDuration, formatFileSize } from "@/lib/format"
import { cn } from "@/lib/utils"

import { getPreview } from "../message-preview"
import { send } from "../outbox"
import { MAX_FILE_BYTES, MAX_TEXT_LENGTH, type MessageItem } from "../types"
import { useRecorder } from "../use-recorder"

export type ComposerHandle = { attach: (file: File) => void; focus: () => void }

type ComposerProps = {
  ref: Ref<ComposerHandle>
  conversationId: string
  replyTo: MessageItem | null
  onCancelReply: () => void
  onSent: () => void
}

/** Half-written messages, kept while someone looks at another chat. */
const drafts = new Map<string, string>()

export function Composer({ ref, conversationId, replyTo, onCancelReply, onSent }: ComposerProps) {
  const [text, setText] = useState(() => drafts.get(conversationId) ?? "")
  const [file, setFile] = useState<File | null>(null)
  const [isNote, setIsNote] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const recorder = useRecorder()

  useEffect(() => {
    if (text) drafts.set(conversationId, text)
    else drafts.delete(conversationId)
  }, [conversationId, text])

  function attach(next: File) {
    if (next.size > MAX_FILE_BYTES) {
      toast.error(`${next.name} is ${formatFileSize(next.size)}. WhatsApp files can have at most 16 MB.`)
      return
    }
    setIsNote(false)
    setFile(next)
    field.current?.focus()
  }

  useImperativeHandle(ref, () => ({ attach, focus: () => field.current?.focus() }))

  function dispatch(message: { kind: "message" | "voice" | "note"; text: string; file: File | null; seconds: number | null }) {
    const quoted = replyTo && message.kind === "message" ? { id: replyTo.id, type: replyTo.type, body: replyTo.body } : null
    void send({ conversationId, quoted, ...message }).then(({ error }) => {
      onSent()
      // The message itself shows this too, but the sender may already be in another chat.
      if (error) toast.error(`A message was not sent. ${error}`)
    })
    onCancelReply()
    onSent()
  }

  function submit() {
    const body = text.trim()
    if (!body && !file) return
    if (body.length > MAX_TEXT_LENGTH) {
      toast.error(`This message has ${body.length} characters. WhatsApp allows ${MAX_TEXT_LENGTH}.`)
      return
    }
    dispatch({ kind: isNote ? "note" : "message", text: body, file: isNote ? null : file, seconds: null })
    setText("")
    setFile(null)
    setIsNote(false)
    field.current?.focus()
  }

  async function sendVoice() {
    const recording = await recorder.finish()
    if (!recording) toast("Too short. Hold on for at least a second.")
    else dispatch({ kind: "voice", text: "", file: recording.file, seconds: recording.seconds })
  }

  if (recorder.isRecording) {
    return (
      <div className="flex items-center gap-3 border-t bg-card p-3">
        <Button variant="ghost" size="icon-lg" aria-label="Discard recording" onClick={recorder.cancel}>
          <Trash2Icon />
        </Button>
        <p role="status" className="flex flex-1 items-center gap-2">
          <span className="size-2.5 animate-pulse rounded-full bg-destructive" />
          Recording
          <span className="text-muted-foreground tabular-nums" aria-hidden>
            {formatDuration(recorder.seconds)}
          </span>
        </p>
        <Button size="icon-lg" aria-label="Send voice message" className="rounded-full" onClick={() => void sendVoice()}>
          <SendHorizontalIcon />
        </Button>
      </div>
    )
  }

  const canSend = Boolean(text.trim() || file)
  const quotePreview = replyTo ? getPreview(replyTo) : null

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
      className={cn("border-t bg-card", isNote && "bg-chart-3/10")}
    >
      {replyTo && quotePreview ? (
        <Attached
          label={`Replying to ${replyTo.direction === "in" ? "the customer" : (replyTo.sentBy?.name ?? "our message")}`}
          text={quotePreview.text}
          removeLabel="Cancel reply"
          onRemove={onCancelReply}
        />
      ) : null}
      {file ? (
        <Attached
          icon
          label={file.name}
          text={formatFileSize(file.size)}
          removeLabel="Remove file"
          onRemove={() => setFile(null)}
        />
      ) : null}
      {isNote ? (
        <p className="flex items-center gap-1.5 px-4 pt-2 text-sm font-medium">
          <LockIcon className="size-3.5" />
          Only the team sees this note
        </p>
      ) : null}

      <div className="flex items-end gap-1 p-2">
        <input
          ref={picker}
          type="file"
          hidden
          onChange={(event) => {
            const next = event.target.files?.[0]
            if (next) attach(next)
            event.target.value = ""
          }}
        />
        <Button type="button" variant="ghost" size="icon-lg" aria-label="Attach file" onClick={() => picker.current?.click()}>
          <PaperclipIcon />
        </Button>
        <Button
          type="button"
          variant={isNote ? "secondary" : "ghost"}
          size="icon-lg"
          aria-label="Write a note for the team"
          aria-pressed={isNote}
          onClick={() => {
            setIsNote(!isNote)
            setFile(null)
            field.current?.focus()
          }}
        >
          <LockIcon />
        </Button>
        <Textarea
          ref={field}
          rows={1}
          dir="auto"
          value={text}
          aria-label={isNote ? "Note" : "Message"}
          placeholder={isNote ? "Note for the team" : "Message"}
          onChange={(event) => setText(event.target.value)}
          onPaste={(event) => {
            const pasted = event.clipboardData.files[0]
            if (!pasted) return
            event.preventDefault()
            attach(pasted)
          }}
          onKeyDown={(event) => {
            // Enter also confirms a word in Bangla and other input methods; that must not send.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
            // On a phone's keyboard Enter makes a new line, as in WhatsApp.
            if (window.matchMedia("(pointer: coarse)").matches) return
            event.preventDefault()
            submit()
          }}
          className="max-h-40 min-h-9 flex-1 resize-none rounded-2xl bg-background px-3 py-1.5"
        />
        {canSend ? (
          <Button type="submit" size="icon-lg" aria-label={isNote ? "Save note" : "Send"} className="rounded-full">
            <SendHorizontalIcon />
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            aria-label="Record voice message"
            onClick={() => void recorder.start().then((problem) => problem && toast.error(problem))}
          >
            <MicIcon />
          </Button>
        )}
      </div>
    </form>
  )
}

type AttachedProps = { icon?: boolean; label: string; text: string; removeLabel: string; onRemove: () => void }

function Attached({ icon, label, text, removeLabel, onRemove }: AttachedProps) {
  return (
    <div className="mx-3 mt-2 flex items-center gap-2 rounded-lg bg-muted py-1 pr-1 pl-3">
      {icon ? <FileTextIcon className="size-5 shrink-0 text-muted-foreground" /> : null}
      <div className="min-w-0 flex-1 text-sm">
        <p className="truncate font-medium">{label}</p>
        <p className="truncate text-muted-foreground">{text}</p>
      </div>
      <Button type="button" variant="ghost" size="icon-lg" aria-label={removeLabel} onClick={onRemove}>
        <XIcon />
      </Button>
    </div>
  )
}
