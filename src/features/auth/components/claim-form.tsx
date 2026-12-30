"use client"

import { useActionState } from "react"

import { FormError } from "@/components/shared/form-error"
import { FormField } from "@/components/shared/form-field"
import { SubmitButton } from "@/components/shared/submit-button"
import { Card, CardContent } from "@/components/ui/card"
import { FieldGroup } from "@/components/ui/field"

import { claimSuperAdmin, type FormState } from "../actions"

export function ClaimForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(claimSuperAdmin, {})

  return (
    <Card className="max-w-lg">
      <CardContent>
        <form action={action} noValidate>
          <FieldGroup>
            <FormError>{state.error}</FormError>
            <FormField
              label="Setup key"
              name="setupKey"
              type="password"
              autoComplete="off"
              hint="The SUPER_PASSWORD value from the server's .env file."
              error={state.fields?.setupKey}
            />
            <SubmitButton pending={pending}>Become super admin</SubmitButton>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}
