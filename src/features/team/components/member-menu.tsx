"use client"

import { HistoryIcon, KeyRoundIcon, MoreHorizontalIcon, ShieldIcon, UserCheckIcon, UserXIcon } from "lucide-react"
import Link from "next/link"
import { useActionState, useState, useTransition } from "react"
import { toast } from "sonner"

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
  resetMemberPassword,
  setMemberActive,
  setMemberRole,
  type TeamActionResult,
  type TeamFormState,
} from "../actions"
import type { TeamMember } from "../types"

export function MemberMenu({ member, isSelf }: { member: TeamMember; isSelf: boolean }) {
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [pending, startTransition] = useTransition()

  const run = (action: () => Promise<TeamActionResult>, done: string, undo?: () => Promise<TeamActionResult>) =>
    startTransition(async () => {
      const result = await action()
      if (!result.ok) toast.error(result.error)
      else toast(done, undo ? { action: { label: "Undo", onClick: () => run(undo, "Undone") } } : undefined)
    })

  const nextRole = member.role === "admin" ? "agent" : "admin"

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-lg" aria-label={`Options for ${member.name}`} disabled={pending}>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link href={`/activity?user=${member.id}`}>
              <HistoryIcon />
              See activity
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setPasswordOpen(true)}>
            <KeyRoundIcon />
            Set new password
          </DropdownMenuItem>
          {member.active && !isSelf ? (
            <DropdownMenuItem
              onSelect={() =>
                run(
                  () => setMemberRole(member.id, nextRole),
                  `${member.name} is now an ${nextRole}`,
                  () => setMemberRole(member.id, member.role)
                )
              }
            >
              <ShieldIcon />
              {nextRole === "admin" ? "Make admin" : "Make agent"}
            </DropdownMenuItem>
          ) : null}
          {isSelf ? null : (
            <>
              <DropdownMenuSeparator />
              {member.active ? (
                <DropdownMenuItem
                  variant="destructive"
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
                <DropdownMenuItem
                  onSelect={() => run(() => setMemberActive(member.id, true), `${member.name} can sign in again`)}
                >
                  <UserCheckIcon />
                  Turn access on
                </DropdownMenuItem>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}>
        <DialogContent>
          <PasswordForm member={member} onDone={() => setPasswordOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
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
