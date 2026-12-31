import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { connection } from "next/server"
import { Suspense } from "react"

import { AuthCardSkeleton } from "@/features/auth/components/auth-card"
import { ForgotPasswordForm } from "@/features/auth/components/forgot-password-form"
import { getCurrentUser } from "@/lib/session"

export const metadata: Metadata = { title: "Forgot password" }

async function ForgotPassword() {
  await connection()
  if (await getCurrentUser()) redirect("/inbox")
  return <ForgotPasswordForm />
}

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <ForgotPassword />
    </Suspense>
  )
}
