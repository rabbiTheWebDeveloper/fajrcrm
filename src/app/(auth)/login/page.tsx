import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { connection } from "next/server"
import { Suspense } from "react"

import { AuthCardSkeleton } from "@/features/auth/components/auth-card"
import { LoginForm } from "@/features/auth/components/login-form"
import { hasUsers } from "@/features/auth/queries"
import { getCurrentUser } from "@/lib/session"

export const metadata: Metadata = { title: "Sign in" }

async function Login({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  await connection()
  const { from } = await searchParams
  if (await getCurrentUser()) redirect("/inbox")
  if (!(await hasUsers())) redirect("/setup")
  return <LoginForm from={typeof from === "string" ? from : ""} />
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <Login searchParams={searchParams} />
    </Suspense>
  )
}
