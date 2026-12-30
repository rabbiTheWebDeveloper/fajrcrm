"use client"

import { MoreHorizontalIcon, PencilIcon, Trash2Icon, UnplugIcon } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { FormField } from "@/components/shared/form-field"
import { SubmitButton } from "@/components/shared/submit-button"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

import { disconnectPhone, removeNumber, renameNumber } from "../actions"
import type { NumberItem } from "../types"

type NumberMenuProps = { number: NumberItem; isConnected: boolean; onChanged: () => void }

export function NumberMenu({ number, isConnected, onChanged }: NumberMenuProps) {
  const [dialog, setDialog] = useState<"rename" | "disconnect" | "remove" | null>(null)
  const close = () => setDialog(null)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-lg" aria-label={`Options for ${number.label}`}>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52">
          <DropdownMenuItem onSelect={() => setDialog("rename")}>
            <PencilIcon />
            Rename
          </DropdownMenuItem>
          {isConnected ? (
            <DropdownMenuItem onSelect={() => setDialog("disconnect")}>
              <UnplugIcon />
              Disconnect phone
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog("remove")}>
            <Trash2Icon />
            Remove number
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={dialog === "rename"} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <RenameForm number={number} onDone={close} />
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={dialog === "disconnect"}
        onClose={close}
        title={`Disconnect the phone of ${number.label}?`}
        description="No messages can be sent or received on this number until someone scans a new code with the phone."
        confirmLabel="Disconnect phone"
        onConfirm={async () => {
          const result = await disconnectPhone(number.id)
          if (result.ok) {
            toast(`The phone of ${number.label} is disconnected`)
            onChanged()
          }
          return result
        }}
      />
      <ConfirmDialog
        open={dialog === "remove"}
        onClose={close}
        title={`Remove ${number.label}?`}
        description={
          number.managed
            ? "Its phone is signed out and no more messages arrive. Chats so far stay readable in the CRM."
            : "No more messages arrive in the CRM. Chats so far stay readable, and the number stays on the WhatsApp server. You can add it again with its token."
        }
        confirmLabel="Remove number"
        onConfirm={async () => {
          const result = await removeNumber(number.id)
          if (result.ok) toast(`${number.label} is removed`)
          return result
        }}
      />
    </>
  )
}

function RenameForm({ number, onDone }: { number: NumberItem; onDone: () => void }) {
  const [error, setError] = useState<string>()
  const [pending, startTransition] = useTransition()

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        const name = String(new FormData(event.currentTarget).get("label") ?? "")
        if (pending) return
        startTransition(async () => {
          const result = await renameNumber(number.id, name)
          if (result.ok) onDone()
          else setError(result.error)
        })
      }}
    >
      <DialogHeader>
        <DialogTitle>Rename {number.label}</DialogTitle>
        <DialogDescription>Only the team sees this name.</DialogDescription>
      </DialogHeader>
      <FormField label="Name" name="label" autoComplete="off" maxLength={40} defaultValue={number.label} error={error} />
      <DialogFooter>
        <SubmitButton pending={pending}>Save name</SubmitButton>
      </DialogFooter>
    </form>
  )
}
