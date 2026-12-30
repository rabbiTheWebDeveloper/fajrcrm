import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/shared/page-header"
import {
  LeadsTable,
  LeadsTableSkeleton,
} from "@/features/leads/components/leads-table"

export const metadata: Metadata = { title: "Leads" }

export default function LeadsPage() {
  return (
    <>
      <PageHeader title="Leads" description="People who may become customers." />
      <Suspense fallback={<LeadsTableSkeleton />}>
        <LeadsTable />
      </Suspense>
    </>
  )
}
