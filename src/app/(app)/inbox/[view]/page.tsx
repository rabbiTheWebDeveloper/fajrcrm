import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { inboxLabels, inboxViews, toInboxView } from "@/config/crm"
import { InboxPage } from "@/features/inbox/components/inbox-page"
import { InboxSkeleton } from "@/features/inbox/components/inbox-skeleton"

type Props = PageProps<"/inbox/[view]">

export const generateStaticParams = () => inboxViews.map((view) => ({ view }))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const view = toInboxView((await params).view)
  return { title: view ? inboxLabels[view] : "Inbox" }
}

async function Inbox({ params }: Pick<Props, "params">) {
  const view = toInboxView((await params).view)
  if (!view) notFound()
  return <InboxPage view={view} />
}

export default function Page({ params }: Props) {
  return (
    <main className="h-[calc(100dvh-3rem)] min-h-0">
      <Suspense fallback={<InboxSkeleton />}>
        <Inbox params={params} />
      </Suspense>
    </main>
  )
}
