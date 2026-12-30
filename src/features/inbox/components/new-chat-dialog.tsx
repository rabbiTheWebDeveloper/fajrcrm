"use client"

import { SquarePenIcon } from "lucide-react"
import { useState } from "react"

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
import { FieldGroup } from "@/components/ui/field"
import { sendJson } from "@/lib/fetcher"

import type { ConversationItem } from "../types"

export function NewChatDialog({ onStarted }: { onStarted: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)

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
            <DialogDescription>Nothing is sent until you write a message.</DialogDescription>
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
