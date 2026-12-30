"use client"

import { UserPlusIcon } from "lucide-react"
import { useActionState, useState } from "react"
import { toast } from "sonner"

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
import { PASSWORD_HINT } from "@/lib/password"

import { addMember, type TeamFormState } from "../actions"
import { MemberFields } from "./member-fields"

export function AddMemberDialog() {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="lg">
          <UserPlusIcon />
          Add user
        </Button>
      </DialogTrigger>
      <DialogContent>
        {/* Mounted anew each time, so the form starts empty. */}
        <AddMemberForm onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

function AddMemberForm({ onDone }: { onDone: () => void }) {
  const [state, action, pending] = useActionState<TeamFormState, FormData>(async (previous, form) => {
    const next = await addMember(previous, form)
    if (next.done) {
      toast(`${form.get("name")} can sign in now`)
      onDone()
    }
    return next
  }, {})

  return (
    <form action={action} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Add user</DialogTitle>
        <DialogDescription>No email is sent. Give them the password yourself.</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <MemberFields state={state}>
          <FormField
            label="Password"
            name="password"
            type="password"
            autoComplete="new-password"
            hint={PASSWORD_HINT}
            error={state.fields?.password}
          />
        </MemberFields>
      </FieldGroup>
      <DialogFooter>
        <SubmitButton pending={pending}>Add user</SubmitButton>
      </DialogFooter>
    </form>
  )
}
