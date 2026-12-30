"use client"

import { useActionState } from "react"

import { FormError } from "@/components/shared/form-error"
import { FormField } from "@/components/shared/form-field"
import { SubmitButton } from "@/components/shared/submit-button"
import { FieldGroup } from "@/components/ui/field"
import { PASSWORD_HINT } from "@/lib/password"

import { createFirstAdmin, type FormState } from "../actions"
import { AuthCard } from "./auth-card"

export function SetupForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createFirstAdmin, {})

  return (
    <AuthCard title="Create the super admin" description="This account manages all users and WhatsApp numbers.">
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
          <FormField
            label="Full name"
            name="name"
            autoComplete="name"
            defaultValue={state.values?.name}
            error={state.fields?.name}
          />
          <FormField
            label="Email"
            name="email"
            type="email"
            autoComplete="username"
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
          <SubmitButton pending={pending} size="lg" className="h-10">
            Create super admin
          </SubmitButton>
        </FieldGroup>
      </form>
    </AuthCard>
  )
}
