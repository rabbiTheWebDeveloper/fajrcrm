import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/shared/page-header"
import { AddMemberDialog } from "@/features/team/components/add-member-dialog"
import { TeamTable, TeamTableSkeleton } from "@/features/team/components/team-table"

export const metadata: Metadata = { title: "Team" }

export default function TeamPage() {
  return (
    <>
      <PageHeader title="Team" description="Who can sign in to the CRM." actions={<AddMemberDialog />} />
      <Suspense fallback={<TeamTableSkeleton />}>
        <TeamTable />
      </Suspense>
    </>
  )
}
