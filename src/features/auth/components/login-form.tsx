"use client"

import { useActionState } from "react"

import { FormError } from "@/components/shared/form-error"
import { FormField } from "@/components/shared/form-field"
import { SubmitButton } from "@/components/shared/submit-button"
import { FieldGroup } from "@/components/ui/field"

import { signIn, type FormState } from "../actions"
import { AuthCard } from "./auth-card"

export function LoginForm({ from }: { from: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(signIn, {})

  return (
    <AuthCard title="Sign in">
      <form action={action} noValidate>
        <FieldGroup>
          <FormError>{state.error}</FormError>
          <input type="hidden" name="from" value={from} />
          <FormField
            label="Email"
            name="email"
            type="email"
            autoComplete="username"
            autoFocus
            defaultValue={state.values?.email}
            error={state.fields?.email}
          />
          <FormField
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            error={state.fields?.password}
          />
          <SubmitButton pending={pending} size="lg" className="h-10">
            Sign in
          </SubmitButton>
          <p className="text-sm text-muted-foreground">Forgot your password? Ask an admin to set a new one.</p>
        </FieldGroup>
      </form>
    </AuthCard>
  )
}
