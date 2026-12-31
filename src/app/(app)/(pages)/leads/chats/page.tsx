import type { Metadata } from "next"
import { Suspense } from "react"

import { ChatLeads, ChatLeadsSkeleton } from "@/features/leads/components/chat-leads"

export const metadata: Metadata = { title: "Chats by stage" }

export default function ChatLeadsPage({ searchParams }: PageProps<"/leads/chats">) {
  return (
    <Suspense fallback={<ChatLeadsSkeleton />}>
      <ChatLeads searchParams={searchParams} />
    </Suspense>
  )
}
