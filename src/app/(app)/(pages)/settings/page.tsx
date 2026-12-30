import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { PasswordForm } from "@/features/auth/components/password-form"
import { ConnectionSettings } from "@/features/connection/components/connection-settings"
import { requireUser } from "@/lib/session"

export const metadata: Metadata = { title: "Settings" }

async function WhatsAppSettings() {
  const user = await requireUser()
  return user.role === "admin" ? <ConnectionSettings /> : null
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <Suspense fallback={<Skeleton className="h-80 w-full rounded-xl" />}>
        <WhatsAppSettings />
      </Suspense>
      <PasswordForm />
    </>
  )
}
