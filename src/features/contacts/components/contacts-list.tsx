import { ContactIcon, SearchXIcon } from "lucide-react"

import { EmptyState } from "@/components/shared/empty-state"
import { PaginationLinks } from "@/components/shared/pagination-links"
import { PeopleTable } from "@/components/shared/people-table"
import { SearchForm } from "@/components/shared/search-form"
import { getPeople } from "@/service/people"

type ContactsListProps = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export async function ContactsList({ searchParams }: ContactsListProps) {
  const params = await searchParams
  const query = typeof params.q === "string" ? params.q.trim() : ""
  const page = Math.max(1, Math.floor(Number(params.page)) || 1)
  const { rows, pages } = await getPeople({ search: query, page })

  return (
    <>
      <SearchForm action="/contacts" label="Name, number or email" query={query} />
      {rows.length > 0 ? (
        <PeopleTable rows={rows} />
      ) : query ? (
        <EmptyState icon={SearchXIcon} title={`Nothing found for “${query}”`} description="Check the spelling, or search by number." />
      ) : (
        <EmptyState icon={ContactIcon} title="No contacts yet" description="They appear with their first WhatsApp message." />
      )}
      <PaginationLinks path="/contacts" params={query ? { q: query } : {}} page={page} pages={pages} />
    </>
  )
}
