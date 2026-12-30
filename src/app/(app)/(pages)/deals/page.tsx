import type { Metadata } from "next"
import { BriefcaseIcon } from "lucide-react"

import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Deals" }

export default function DealsPage() {
  return (
    <>
      <PageHeader title="Deals" description="Open opportunities and their stage." />
      <EmptyState
        icon={BriefcaseIcon}
        title="No deals yet"
        description="Deals you open will show up here."
      />
    </>
  )
}
