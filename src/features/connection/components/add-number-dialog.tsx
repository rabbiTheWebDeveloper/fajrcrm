"use client"

import { PlusIcon } from "lucide-react"
import { useActionState, useState } from "react"
import { toast } from "sonner"

import { FormError } from "@/components/shared/form-error"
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

import { addNumber, type AddNumberState } from "../actions"
import { QrCode } from "./qr-code"

type Added = NonNullable<AddNumberState["added"]>

/** `canCreate`: the server's own key is set, so a number needs nothing but a name and a scan. */
export function AddNumberDialog({ canCreate }: { canCreate: boolean }) {
  const [open, setOpen] = useState(false)
  const [added, setAdded] = useState<Added | null>(null)

  function change(next: boolean) {
    setOpen(next)
    setAdded(null)
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button size="lg">
          <PlusIcon />
          Add number
        </Button>
      </DialogTrigger>
      <DialogContent>
        {added ? (
          <QrCode number={added} initialQr={added.qr} onConnected={() => change(false)} />
        ) : (
          <AddNumberForm
            canCreate={canCreate}
            onAdded={(number) => {
              if (!number.connected) return setAdded(number)
              toast(`${number.label} is connected`)
              change(false)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function AddNumberForm({ canCreate, onAdded }: { canCreate: boolean; onAdded: (number: Added) => void }) {
  const [isNew, setIsNew] = useState(canCreate)
  const [state, action, pending] = useActionState<AddNumberState, FormData>(async (previous, form) => {
    const next = await addNumber(previous, form)
    if (next.added) onAdded(next.added)
    return next
  }, {})

  return (
    <form action={action} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Add WhatsApp number</DialogTitle>
        <DialogDescription>
          {isNew
            ? "Next you scan a code with the phone of this number."
            : "Create an instance in Evolution first, then copy its name and token here."}
        </DialogDescription>
      </DialogHeader>
      <input type="hidden" name="mode" value={isNew ? "new" : "existing"} />
      <FieldGroup>
        <FormError>{state.error}</FormError>
        <FormField
          label="Name"
          name="label"
          autoComplete="off"
          maxLength={40}
          hint="What the team calls this number, like Admissions."
          defaultValue={state.values?.label}
          error={state.fields?.label}
        />
        {isNew ? null : (
          <>
            <FormField
              label="Instance name"
              name="instance"
              autoComplete="off"
              hint="Exactly as in Evolution."
              defaultValue={state.values?.instance}
              error={state.fields?.instance}
            />
            <FormField label="Token" name="token" type="password" autoComplete="off" error={state.fields?.token} />
          </>
        )}
      </FieldGroup>
      <DialogFooter className="sm:justify-between">
        {canCreate ? (
          <Button type="button" variant="ghost" onClick={() => setIsNew(!isNew)}>
            {isNew ? "Use an existing instance" : "Create a new one"}
          </Button>
        ) : (
          <span />
        )}
        <SubmitButton pending={pending}>Add number</SubmitButton>
      </DialogFooter>
    </form>
  )
}
