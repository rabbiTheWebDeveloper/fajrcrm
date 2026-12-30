import type { Metadata } from "next"
import { SettingsIcon } from "lucide-react"

import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Settings" }

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Workspace and account preferences." />
      <EmptyState
        icon={SettingsIcon}
        title="No settings yet"
        description="Preferences will appear here."
      />
    </>
  )
}
