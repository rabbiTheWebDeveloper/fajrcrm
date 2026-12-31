import type { Metadata } from "next"
import { Suspense } from "react"

import { InboxPage } from "@/features/inbox/components/inbox-page"
import { InboxSkeleton } from "@/features/inbox/components/inbox-skeleton"

export const metadata: Metadata = { title: "Inbox" }

export default function Page() {
  return (
    <main className="h-[calc(100dvh-3rem)] min-h-0">
      <Suspense fallback={<InboxSkeleton />}>
        <InboxPage view={null} />
      </Suspense>
    </main>
  )
}
