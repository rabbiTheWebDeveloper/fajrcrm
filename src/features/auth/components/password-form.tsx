"use client"

import { useActionState } from "react"

import { FormError } from "@/components/shared/form-error"
import { FormField } from "@/components/shared/form-field"
import { SubmitButton } from "@/components/shared/submit-button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { FieldGroup } from "@/components/ui/field"
import { PASSWORD_HINT } from "@/lib/password"

import { changeOwnPassword, type FormState } from "../actions"

export function PasswordForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(changeOwnPassword, {})

  return (
    <Card>
      <CardHeader>
        <CardTitle>Your password</CardTitle>
        <CardDescription>Changing it signs you out on your other devices.</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} noValidate className="max-w-sm">
          <FieldGroup>
            <FormError>{state.error}</FormError>
            <FormField
              label="Current password"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              error={state.fields?.currentPassword}
            />
            <FormField
              label="New password"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              hint={PASSWORD_HINT}
              error={state.fields?.newPassword}
            />
            <div className="flex items-center gap-3">
              <SubmitButton pending={pending}>Change password</SubmitButton>
              <p role="status" className="text-sm text-muted-foreground">
                {state.done && !pending ? "Password changed" : null}
              </p>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}
