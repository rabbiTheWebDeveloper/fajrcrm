import type { Metadata } from "next"
import { Suspense } from "react"

import { InboxScreen } from "@/features/inbox/components/inbox-screen"
import { InboxSkeleton } from "@/features/inbox/components/inbox-skeleton"
import { requireUser } from "@/lib/session"

export const metadata: Metadata = { title: "Inbox" }

async function Inbox() {
  const user = await requireUser()
  return <InboxScreen user={{ id: user.id, name: user.name, canManageNumbers: user.role === "super-admin" }} />
}

export default function InboxPage() {
  return (
    <main className="h-[calc(100dvh-3rem)] min-h-0">
      <h1 className="sr-only">Inbox</h1>
      <Suspense fallback={<InboxSkeleton />}>
        <Inbox />
      </Suspense>
    </main>
  )
}
