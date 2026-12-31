import type { Metadata } from "next"
import { Suspense } from "react"

import { LeadsList, LeadsListSkeleton } from "@/features/leads/components/leads-list"

export const metadata: Metadata = { title: "Leads" }

export default function LeadsPage({ searchParams }: PageProps<"/leads">) {
  return (
    <Suspense fallback={<LeadsListSkeleton />}>
      <LeadsList searchParams={searchParams} />
    </Suspense>
  )
}
