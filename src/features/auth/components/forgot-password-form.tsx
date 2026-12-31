"use client"

import Link from "next/link"
import { useActionState, useState } from "react"

import { FormError } from "@/components/shared/form-error"
import { FormField } from "@/components/shared/form-field"
import { SubmitButton } from "@/components/shared/submit-button"
import { Button } from "@/components/ui/button"
import { FieldGroup } from "@/components/ui/field"
import { PASSWORD_HINT } from "@/lib/password"

import { requestResetCode, resetPassword, type FormState, type ResetRequestState } from "../actions"
import { AuthCard } from "./auth-card"

export function ForgotPasswordForm() {
  const [request, requestAction, requesting] = useActionState<ResetRequestState, FormData>(requestResetCode, {})
  // Going back to the email keeps what was sent; asking again brings the code step back.
  const [leftAt, setLeftAt] = useState<number>()

  if (request.sentTo && request.sentAt !== leftAt) {
    return (
      <CodeStep
        email={request.sentTo}
        request={request}
        requestAction={requestAction}
        requesting={requesting}
        onChangeEmail={() => setLeftAt(request.sentAt)}
      />
    )
  }

  return (
    <AuthCard title="Forgot your password?" description="We email you a code to set a new one.">
      <form action={requestAction} noValidate>
        <FieldGroup>
          <FormError>{request.error}</FormError>
          <FormField
            label="Email"
            name="email"
            type="email"
            autoComplete="username"
            autoFocus
            defaultValue={request.values?.email}
            error={request.fields?.email}
          />
          <SubmitButton pending={requesting} size="lg" className="h-10">
            Send code
          </SubmitButton>
          <Button asChild variant="ghost">
            <Link href="/login">Back to sign in</Link>
          </Button>
        </FieldGroup>
      </form>
    </AuthCard>
  )
}

type CodeStepProps = {
  email: string
  request: ResetRequestState
  requestAction: (form: FormData) => void
  requesting: boolean
  onChangeEmail: () => void
}

function CodeStep({ email, request, requestAction, requesting, onChangeEmail }: CodeStepProps) {
  const [state, action, pending] = useActionState<FormState, FormData>(resetPassword, {})
  const [firstSentAt] = useState(request.sentAt)
  const isNewCode = request.sentAt !== firstSentAt

  return (
    <AuthCard
      title="Enter the code"
      description={`If ${email} has an account, a 6-digit code is on its way there. It works for 10 minutes.`}
    >
      <div className="flex flex-col gap-4">
        <form action={action} noValidate>
          <FieldGroup>
            <FormError>{state.error}</FormError>
            <input type="hidden" name="email" value={email} autoComplete="username" />
            <FormField
              label="Code from the email"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              defaultValue={state.values?.code}
              error={state.fields?.code}
            />
            <FormField
              label="New password"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              hint={PASSWORD_HINT}
              error={state.fields?.newPassword}
            />
            <SubmitButton pending={pending} size="lg" className="h-10">
              Set password and sign in
            </SubmitButton>
          </FieldGroup>
        </form>
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">No email? Look in the spam folder too.</p>
          <FormError>{request.error}</FormError>
          <p role="status" className="text-sm empty:hidden">
            {isNewCode && !request.error && !requesting ? "A new code is on its way. The old one no longer works." : null}
          </p>
          <div className="flex flex-wrap gap-2">
            <form action={requestAction}>
              <input type="hidden" name="email" value={email} />
              <SubmitButton pending={requesting} variant="outline">
                Send a new code
              </SubmitButton>
            </form>
            <Button type="button" variant="ghost" onClick={onChangeEmail}>
              Use another email
            </Button>
          </div>
        </div>
      </div>
    </AuthCard>
  )
}
