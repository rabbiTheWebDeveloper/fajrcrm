import type { Metadata } from "next"
import { LayoutDashboardIcon } from "lucide-react"

import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Dashboard" }

export default function DashboardPage() {
  return (
    <>
      <PageHeader title="Dashboard" description="Your sales at a glance." />
      <EmptyState
        icon={LayoutDashboardIcon}
        title="Nothing to show yet"
        description="Key numbers will appear here once there is data."
      />
    </>
  )
}
