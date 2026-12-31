"use client"

import { useId, useState } from "react"

import { FormField } from "@/components/shared/form-field"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

import { inboxLabels, inboxViews } from "@/config/crm"

import type { TeamFormState } from "../actions"
import { ROLE_HINT, roleLabels } from "../types"

type MemberFieldsProps = {
  state: TeamFormState
  initial?: { name: string; email: string; phone: string; role: string; inboxes: string[] }
  /** Left out when people edit themselves. */
  withRole?: boolean
  /** Extra fields between the contact details and the role. */
  children?: React.ReactNode
}

export function MemberFields({ state, initial, withRole = true, children }: MemberFieldsProps) {
  const roleId = useId()
  const [role, setRole] = useState(initial?.role ?? "agent")
  const value = (name: "name" | "email" | "phone" | "role") => state.values?.[name] ?? initial?.[name]

  return (
    <>
      <FormField label="Full name" name="name" autoComplete="off" defaultValue={value("name")} error={state.fields?.name} />
      <FormField label="Email" name="email" type="email" autoComplete="off" defaultValue={value("email")} error={state.fields?.email} />
      <FormField label="Phone (optional)" name="phone" type="tel" autoComplete="off" defaultValue={value("phone")} error={state.fields?.phone} />
      {children}
      {withRole ? (
        <Field>
          <FieldLabel htmlFor={roleId}>Role</FieldLabel>
          <Select name="role" defaultValue={value("role") || "agent"} key={state.values?.role} onValueChange={(next) => next && setRole(next)}>
            <SelectTrigger id={roleId} className="w-full" aria-describedby={`${roleId}-hint`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="agent">{roleLabels.agent}</SelectItem>
              <SelectItem value="admin">{roleLabels.admin}</SelectItem>
              <SelectItem value="super-admin">{roleLabels["super-admin"]}</SelectItem>
            </SelectContent>
          </Select>
          <FieldDescription id={`${roleId}-hint`}>{ROLE_HINT}</FieldDescription>
        </Field>
      ) : null}
      {withRole && role === "agent" ? (
        <InboxesField
          key={state.values?.inboxes}
          picked={state.values ? state.values.inboxes.split(",") : (initial?.inboxes ?? [])}
          hint={initial ? "They see only chats in these. Others assigned to them become unassigned." : "They see only chats in these."}
          error={state.fields?.inboxes}
        />
      ) : null}
    </>
  )
}

function InboxesField({ picked, hint, error }: { picked: string[]; hint: string; error?: string }) {
  const id = useId()
  return (
    <FieldSet aria-describedby={error ? `${id}-error` : `${id}-hint`} className="gap-3">
      <FieldLegend variant="label">Inboxes</FieldLegend>
      <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>
      <FieldGroup className="gap-3">
        {inboxViews.map((view) => (
          <Field key={view} orientation="horizontal" data-invalid={error ? true : undefined}>
            <Checkbox
              id={`${id}-${view}`}
              name="inboxes"
              value={view}
              defaultChecked={picked.includes(view)}
              aria-invalid={error ? true : undefined}
            />
            <FieldLabel htmlFor={`${id}-${view}`} className="font-normal">
              {inboxLabels[view]}
            </FieldLabel>
          </Field>
        ))}
      </FieldGroup>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </FieldSet>
  )
}
