"use client"

import { UserPlusIcon } from "lucide-react"
import { useActionState, useId, useState } from "react"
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
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PASSWORD_HINT } from "@/lib/password"

import { addMember, type TeamFormState } from "../actions"
import { roleLabels } from "../types"

export function AddMemberDialog() {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="lg">
          <UserPlusIcon />
          Add teammate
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
  const roleId = useId()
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
        <DialogTitle>Add teammate</DialogTitle>
        <DialogDescription>No email is sent. Give them the password yourself.</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <FormField label="Full name" name="name" autoComplete="off" defaultValue={state.values?.name} error={state.fields?.name} />
        <FormField
          label="Email"
          name="email"
          type="email"
          autoComplete="off"
          defaultValue={state.values?.email}
          error={state.fields?.email}
        />
        <FormField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          hint={PASSWORD_HINT}
          error={state.fields?.password}
        />
        <Field>
          <FieldLabel htmlFor={roleId}>Role</FieldLabel>
          <Select name="role" defaultValue={state.values?.role || "agent"} key={state.values?.role}>
            <SelectTrigger id={roleId} className="w-full" aria-describedby={`${roleId}-hint`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="agent">{roleLabels.agent}</SelectItem>
              <SelectItem value="admin">{roleLabels.admin}</SelectItem>
            </SelectContent>
          </Select>
          <FieldDescription id={`${roleId}-hint`}>
            Agents answer chats. Admins also manage the team, WhatsApp and the activity log.
          </FieldDescription>
        </Field>
      </FieldGroup>
      <DialogFooter>
        <SubmitButton pending={pending}>Add teammate</SubmitButton>
      </DialogFooter>
    </form>
  )
}
