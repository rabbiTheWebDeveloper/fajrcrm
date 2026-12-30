import type { Metadata } from "next"

import { PageHeader } from "@/components/shared/page-header"
import { PasswordForm } from "@/features/auth/components/password-form"

export const metadata: Metadata = { title: "Settings" }

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <PasswordForm />
    </>
  )
}
