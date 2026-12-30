"use client"

import { useId } from "react"

import { FormField } from "@/components/shared/form-field"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

import type { TeamFormState } from "../actions"
import { ROLE_HINT, roleLabels } from "../types"

type MemberFieldsProps = {
  state: TeamFormState
  initial?: { name: string; email: string; phone: string; role: string }
  /** Left out when people edit themselves. */
  withRole?: boolean
  /** Extra fields between the contact details and the role. */
  children?: React.ReactNode
}

export function MemberFields({ state, initial, withRole = true, children }: MemberFieldsProps) {
  const roleId = useId()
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
          <Select name="role" defaultValue={value("role") || "agent"} key={state.values?.role}>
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
    </>
  )
}
