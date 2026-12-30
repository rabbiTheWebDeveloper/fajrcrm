import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { connection } from "next/server"
import { Suspense } from "react"

import { AuthCardSkeleton } from "@/features/auth/components/auth-card"
import { SetupForm } from "@/features/auth/components/setup-form"
import { hasUsers } from "@/features/auth/queries"

export const metadata: Metadata = { title: "Set up" }

async function Setup() {
  await connection()
  if (await hasUsers()) redirect("/login")
  return <SetupForm />
}

export default function SetupPage() {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <Setup />
    </Suspense>
  )
}
