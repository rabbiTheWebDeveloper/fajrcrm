import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/shared/page-header"
import { AddMemberDialog } from "@/features/team/components/add-member-dialog"
import { TeamTable, TeamTableSkeleton } from "@/features/team/components/team-table"

export const metadata: Metadata = { title: "Users" }

export default function UsersPage() {
  return (
    <>
      <PageHeader title="Users" description="Who can sign in to the CRM, and what they may do." actions={<AddMemberDialog />} />
      <Suspense fallback={<TeamTableSkeleton />}>
        <TeamTable />
      </Suspense>
    </>
  )
}
