import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/shared/page-header"
import { ActivityLog, ActivityLogSkeleton } from "@/features/activity/components/activity-log"

export const metadata: Metadata = { title: "Activity" }

export default function ActivityPage({ searchParams }: PageProps<"/activity">) {
  return (
    <>
      <PageHeader title="Activity" description="Who read, sent and changed what." />
      <Suspense fallback={<ActivityLogSkeleton />}>
        <ActivityLog searchParams={searchParams} />
      </Suspense>
    </>
  )
}
