"use client"

import { useId, useRef, useState } from "react"
import { toast } from "sonner"

import { FormField } from "@/components/shared/form-field"
import { PersonAvatar } from "@/components/shared/person-avatar"
import { SubmitButton } from "@/components/shared/submit-button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { inboxLabels, type InboxCategory } from "@/config/crm"
import { useInboxSummary } from "@/hooks/use-inbox-summary"
import { sendJson } from "@/lib/fetcher"
import { formatPhone } from "@/lib/phone"

import { usePersonLookup } from "../hooks"
import { send } from "../outbox"
import { MAX_TEXT_LENGTH, type ConversationItem } from "../types"

type NewChatDialogProps = {
  open: boolean
  onClose: () => void
  /** Number to start with, when someone came here from a person. */
  phone: string
  /** Inbox the new chat goes to. Null leaves that to the number. */
  category: InboxCategory | null
  onStarted: (id: string) => void
}

export function NewChatDialog({ open, onClose, ...form }: NewChatDialogProps) {
  // Several buttons open this, so it has to remember which one to go back to.
  const opener = useRef<Element | null>(null)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        onOpenAutoFocus={() => {
          opener.current = document.activeElement
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (opener.current instanceof HTMLElement) opener.current.focus()
        }}
      >
        <NewChatForm {...form} />
      </DialogContent>
    </Dialog>
  )
}

function NewChatForm({ phone: initialPhone, category, onStarted }: Omit<NewChatDialogProps, "open" | "onClose">) {
  const id = useId()
  const [phone, setPhone] = useState(initialPhone)
  const [text, setText] = useState("")
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)
  const numbers = useInboxSummary().data?.numbers ?? []
  const [picked, setPicked] = useState<string>()
  const numberId = picked ?? numbers[0]?.id
  const lookup = usePersonLookup(phone, numberId)
  const person = lookup.person
  const message = text.trim()

  async function start(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const name = new FormData(event.currentTarget).get("name")
    setPending(true)
    setError(undefined)
    try {
      const chat = await sendJson<ConversationItem>("/api/inbox/conversations", "POST", {
        phone,
        name: name ?? undefined,
        numberId,
        category: category ?? undefined,
      })
      if (message) {
        const result = await send({ conversationId: chat.id, kind: "message", text: message, file: null, seconds: null, quoted: null })
        // The chat opens all the same: the message waits there, with a way to try again.
        if (result.error) toast.error(`The message was not sent. ${result.error}`)
      }
      onStarted(chat.id)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Something went wrong. Try again.")
      setPending(false)
    }
  }

  return (
    <form onSubmit={start} noValidate className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle>New chat</DialogTitle>
        <DialogDescription>
          {category ? `A new contact goes to ${inboxLabels[category]}. ` : null}
          Without a message, the chat only opens.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <FormField
          label="WhatsApp number"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          hint="Like 01712345678, or with + and country code."
          value={phone}
          onChange={(event) => {
            setPhone(event.target.value)
            setError(undefined)
          }}
          error={error ?? lookup.error}
        />
        {numbers.length > 1 ? (
          <Field>
            <FieldLabel htmlFor={`${id}-from`}>Write from</FieldLabel>
            <Select value={numberId} onValueChange={setPicked}>
              <SelectTrigger id={`${id}-from`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {numbers.map((number) => (
                  <SelectItem key={number.id} value={number.id}>
                    {number.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : null}
        <div role="status" className="empty:hidden">
          {person ? (
            <div className="flex items-center gap-3 rounded-xl bg-muted p-3">
              <PersonAvatar name={person.name ?? ""} photo={person.photo} className="size-12" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{person.name ?? formatPhone(person.phone)}</p>
                <p className="text-sm text-muted-foreground">
                  {person.name ? `${formatPhone(person.phone)} · ` : null}
                  {person.chatId ? "You already have a chat" : "On WhatsApp"}
                </p>
              </div>
            </div>
          ) : lookup.isLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner />
              Looking for this number on WhatsApp
            </p>
          ) : null}
        </div>
        <Field>
          <FieldLabel htmlFor={`${id}-message`}>Message (optional)</FieldLabel>
          <Textarea
            id={`${id}-message`}
            dir="auto"
            rows={3}
            maxLength={MAX_TEXT_LENGTH}
            value={text}
            onChange={(event) => setText(event.target.value)}
            className="max-h-48"
          />
        </Field>
        {person?.chatId ? null : (
          <FormField
            label="Name (optional)"
            name="name"
            autoComplete="off"
            maxLength={120}
            hint="For the team. Without it, their WhatsApp name is used."
          />
        )}
      </FieldGroup>
      <DialogFooter>
        <SubmitButton pending={pending}>{message ? "Send message" : "Open chat"}</SubmitButton>
      </DialogFooter>
    </form>
  )
}
