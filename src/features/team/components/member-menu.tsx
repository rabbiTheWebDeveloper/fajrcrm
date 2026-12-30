"use client"

import {
  HistoryIcon,
  KeyRoundIcon,
  LogOutIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Trash2Icon,
  UserCheckIcon,
  UserXIcon,
} from "lucide-react"
import Link from "next/link"
import { useActionState, useState, useTransition } from "react"
import { toast } from "sonner"

import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { FormError } from "@/components/shared/form-error"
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
import { FieldGroup } from "@/components/ui/field"
import { PASSWORD_HINT } from "@/lib/password"

import {
  deleteMember,
  resetMemberPassword,
  setMemberActive,
  signOutMember,
  updateMember,
  type TeamActionResult,
  type TeamFormState,
} from "../actions"
import type { TeamMember } from "../types"
import { MemberFields } from "./member-fields"

type OpenDialog = "edit" | "password" | "delete" | null

export function MemberMenu({ member, isSelf }: { member: TeamMember; isSelf: boolean }) {
  const [dialog, setDialog] = useState<OpenDialog>(null)
  const [pending, startTransition] = useTransition()
  const close = () => setDialog(null)

  const run = (action: () => Promise<TeamActionResult>, done: string, undo?: () => Promise<TeamActionResult>) =>
    startTransition(async () => {
      const result = await action()
      if (!result.ok) toast.error(result.error)
      else toast(done, undo ? { action: { label: "Undo", onClick: () => run(undo, "Undone") } } : undefined)
    })

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-lg" aria-label={`Options for ${member.name}`} disabled={pending}>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52">
          <DropdownMenuItem onSelect={() => setDialog("edit")}>
            <PencilIcon />
            Edit details
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog("password")}>
            <KeyRoundIcon />
            Set new password
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/activity?user=${member.id}`}>
              <HistoryIcon />
              See activity
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() =>
              run(() => signOutMember(member.id), isSelf ? "Your other devices are signed out" : `${member.name} is signed out everywhere`)
            }
          >
            <LogOutIcon />
            {isSelf ? "Sign out other devices" : "Sign out everywhere"}
          </DropdownMenuItem>
          {isSelf ? null : member.active ? (
            <DropdownMenuItem
              onSelect={() =>
                run(
                  () => setMemberActive(member.id, false),
                  `${member.name} is signed out and can't sign in`,
                  () => setMemberActive(member.id, true)
                )
              }
            >
              <UserXIcon />
              Turn access off
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => run(() => setMemberActive(member.id, true), `${member.name} can sign in again`)}>
              <UserCheckIcon />
              Turn access on
            </DropdownMenuItem>
          )}
          {isSelf ? null : (
            <DropdownMenuItem variant="destructive" onSelect={() => setDialog("delete")}>
              <Trash2Icon />
              Delete account
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={dialog === "edit" || dialog === "password"} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          {dialog === "edit" ? <EditForm member={member} isSelf={isSelf} onDone={close} /> : null}
          {dialog === "password" ? <PasswordForm member={member} onDone={close} /> : null}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={dialog === "delete"}
        onClose={close}
        title={`Delete the account of ${member.name}?`}
        description="They are signed out now, and chats assigned to them become unassigned. What they read and sent stays on record. This can't be undone."
        confirmLabel="Delete account"
        onConfirm={async () => {
          const result = await deleteMember(member.id)
          if (result.ok) toast(`The account of ${member.name} is deleted`)
          return result
        }}
      />
    </>
  )
}

function EditForm({ member, isSelf, onDone }: { member: TeamMember; isSelf: boolean; onDone: () => void }) {
  const [state, action, pending] = useActionState<TeamFormState, FormData>(async (previous, form) => {
    const next = await updateMember(previous, form)
    if (next.done) {
      toast("Changes saved")
      onDone()
    }
    return next
  }, {})

  return (
    <form action={action} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Edit {member.name}</DialogTitle>
        <DialogDescription>
          {isSelf ? "Another super admin can change your role." : "They sign in with this email from now on."}
        </DialogDescription>
      </DialogHeader>
      <input type="hidden" name="userId" value={member.id} />
      <FieldGroup>
        <FormError>{state.error}</FormError>
        <MemberFields state={state} initial={member} withRole={!isSelf} />
      </FieldGroup>
      <DialogFooter>
        <SubmitButton pending={pending}>Save changes</SubmitButton>
      </DialogFooter>
    </form>
  )
}

function PasswordForm({ member, onDone }: { member: TeamMember; onDone: () => void }) {
  const [state, action, pending] = useActionState<TeamFormState, FormData>(async (previous, form) => {
    const next = await resetMemberPassword(previous, form)
    if (next.done) {
      toast(`New password set for ${member.name}`)
      onDone()
    }
    return next
  }, {})

  return (
    <form action={action} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>New password for {member.name}</DialogTitle>
        <DialogDescription>This signs them out everywhere. Give them the new password yourself.</DialogDescription>
      </DialogHeader>
      <input type="hidden" name="userId" value={member.id} />
      <FieldGroup>
        <FormError>{state.error}</FormError>
        <FormField
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          hint={PASSWORD_HINT}
          error={state.fields?.password}
        />
      </FieldGroup>
      <DialogFooter>
        <SubmitButton pending={pending}>Set password</SubmitButton>
      </DialogFooter>
    </form>
  )
}
