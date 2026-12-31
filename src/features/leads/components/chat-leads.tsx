import { UserPlusIcon } from "lucide-react"
import Link from "next/link"

import { EmptyState } from "@/components/shared/empty-state"
import { PaginationLinks } from "@/components/shared/pagination-links"
import { PeopleTable } from "@/components/shared/people-table"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { leadStageLabels, leadStages } from "@/config/crm"

import { getChatLeads } from "../queries"

type ChatLeadsProps = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export async function ChatLeads({ searchParams }: ChatLeadsProps) {
  const params = await searchParams
  const stage = leadStages.find((item) => item === params.stage)
  const page = Math.max(1, Math.floor(Number(params.page)) || 1)
  const { rows, pages } = await getChatLeads({ stage, page })

  return (
    <>
      <nav aria-label="Lead stage" className="flex flex-wrap gap-1">
        {[undefined, ...leadStages].map((item) => (
          <Button key={item ?? "all"} asChild variant={item === stage ? "secondary" : "ghost"}>
            <Link href={item ? `/leads/chats?stage=${item}` : "/leads/chats"} aria-current={item === stage ? "page" : undefined}>
              {item ? leadStageLabels[item] : "All"}
            </Link>
          </Button>
        ))}
      </nav>
      {rows.length > 0 ? (
        <PeopleTable rows={rows} />
      ) : (
        <EmptyState
          icon={UserPlusIcon}
          title={stage ? `No chats in “${leadStageLabels[stage]}”` : "No chats with a lead stage yet"}
          description="Open a chat in the inbox and pick a lead stage in the contact details."
        />
      )}
      <PaginationLinks path="/leads/chats" params={stage ? { stage } : {}} page={page} pages={pages} />
    </>
  )
}

export function ChatLeadsSkeleton() {
  return <Skeleton className="h-64 w-full rounded-xl" />
}
