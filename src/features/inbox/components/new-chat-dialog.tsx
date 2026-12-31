"use client"

import { SquarePenIcon } from "lucide-react"
import { useId, useState } from "react"

import { FormField } from "@/components/shared/form-field"
import { SubmitButton } from "@/components/shared/submit-button"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { inboxLabels, type InboxCategory } from "@/config/crm"
import { useInboxSummary } from "@/hooks/use-inbox-summary"
import { sendJson } from "@/lib/fetcher"

import type { ConversationItem } from "../types"

type NewChatDialogProps = {
  /** Inbox the new chat goes to. Null leaves that to the number. */
  category: InboxCategory | null
  onStarted: (id: string) => void
}

export function NewChatDialog({ category, onStarted }: NewChatDialogProps) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)
  const numbers = useInboxSummary().data?.numbers ?? []
  const numberFieldId = useId()

  async function start(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError(undefined)
    try {
      const chat = await sendJson<ConversationItem>("/api/inbox/conversations", "POST", {
        phone: form.get("phone"),
        name: form.get("name"),
        numberId: form.get("numberId") ?? undefined,
        category: category ?? undefined,
      })
      setOpen(false)
      onStarted(chat.id)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Something went wrong. Try again.")
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setError(undefined)
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-lg" aria-label="New chat">
          <SquarePenIcon />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={start} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>New chat</DialogTitle>
            <DialogDescription>
              {category ? `A new contact goes to ${inboxLabels[category]}. ` : null}
              Nothing is sent until you write a message.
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
              error={error}
            />
            {numbers.length > 1 ? (
              <Field>
                <FieldLabel htmlFor={numberFieldId}>Write from</FieldLabel>
                <Select name="numberId" defaultValue={numbers[0].id}>
                  <SelectTrigger id={numberFieldId} className="w-full">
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
            <FormField label="Name (optional)" name="name" autoComplete="off" maxLength={120} />
          </FieldGroup>
          <DialogFooter>
            <SubmitButton pending={pending}>Open chat</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
