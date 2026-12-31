import { MessageCircleIcon, PlugIcon, SearchXIcon, UserPlusIcon } from "lucide-react"
import Link from "next/link"

import { EmptyState } from "@/components/shared/empty-state"
import { FormError } from "@/components/shared/form-error"
import { PaginationLinks } from "@/components/shared/pagination-links"
import { SearchForm } from "@/components/shared/search-form"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDateTime } from "@/lib/format"
import { formatPhone, normalizePhone } from "@/lib/phone"
import { requireUser } from "@/lib/session"
import { ErpError, isErpReady } from "@/service/erp"

import { getLeads } from "../queries"
import { StatusFilter } from "./status-filter"

type LeadsListProps = { searchParams: Promise<Record<string, string | string[] | undefined>> }
type LeadRow = Awaited<ReturnType<typeof getLeads>>["rows"][number]

export async function LeadsList({ searchParams }: LeadsListProps) {
  await requireUser()
  if (!isErpReady()) {
    return <EmptyState icon={PlugIcon} title="The ERP is not connected" description="Leads are kept there. Add ERP_API_URL and ERP_API_KEY to .env, then restart the CRM." />
  }

  const params = await searchParams
  const text = (name: string) => (typeof params[name] === "string" ? params[name].trim().slice(0, 100) : "")
  const [query, status, source] = [text("q"), text("status"), text("source")]
  const page = Math.max(1, Math.floor(Number(params.page)) || 1)

  let result: Awaited<ReturnType<typeof getLeads>>
  try {
    result = await getLeads({ page, status, source, search: query })
  } catch (error) {
    if (error instanceof ErpError) return <FormError>{error.message}</FormError>
    throw error
  }
  const { rows, totalPages, options, sourceCounts, statusCounts } = result

  const chosen = (changes: Record<string, string>) =>
    Object.fromEntries(Object.entries({ q: query, status, source, ...changes }).filter(([, value]) => value))
  const href = (changes: Record<string, string>) => `/leads?${new URLSearchParams(chosen(changes))}`
  const count = (counts: Record<string, number>, key: string) => (counts[key || "all"] ?? 0).toLocaleString("en-US")

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchForm action="/leads" label="Name, number or note" query={query} keep={chosen({ q: "" })} />
        <StatusFilter
          value={status || "all"}
          options={[{ value: "", label: "All statuses" }, ...options.statuses].map((item) => ({
            value: item.value || "all",
            label: `${item.label} (${count(statusCounts, item.value)})`,
            href: href({ status: item.value }),
          }))}
        />
      </div>
      <nav aria-label="Source" className="flex flex-wrap gap-1">
        {[{ value: "", label: "All sources" }, ...options.sources].map((item) => (
          <Button key={item.value} asChild variant={item.value === source ? "secondary" : "ghost"}>
            <Link href={href({ source: item.value })} aria-current={item.value === source ? "page" : undefined}>
              {item.label}
              <span className="text-muted-foreground tabular-nums">{count(sourceCounts, item.value)}</span>
            </Link>
          </Button>
        ))}
      </nav>
      {rows.length > 0 ? (
        <LeadsTable rows={rows} />
      ) : query || status || source ? (
        <EmptyState icon={SearchXIcon} title="No leads match this" description="Try another search, source or status." />
      ) : (
        <EmptyState icon={UserPlusIcon} title="No leads yet" description="Add the first one here, or from a chat in the inbox." />
      )}
      <PaginationLinks path="/leads" params={chosen({})} page={page} pages={totalPages} />
    </>
  )
}

const showPhone = (phone: string) => {
  const digits = normalizePhone(phone)
  return digits ? formatPhone(digits) : phone
}

function LeadsTable({ rows }: { rows: LeadRow[] }) {
  return (
    <Card className="py-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Source</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="max-md:hidden">In charge</TableHead>
            <TableHead className="max-lg:hidden">Country</TableHead>
            <TableHead className="text-right max-md:hidden">Added</TableHead>
            <TableHead className="w-0">
              <span className="sr-only">Chat</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((lead) => (
            <TableRow key={lead.id}>
              <TableCell className="max-w-40 sm:max-w-60">
                {lead.chatId ? (
                  <Link href={`/inbox?chat=${lead.chatId}`} className="block truncate font-medium text-link hover:underline">
                    {lead.name || showPhone(lead.phone)}
                  </Link>
                ) : (
                  <span className="block truncate font-medium">{lead.name || showPhone(lead.phone)}</span>
                )}
                {lead.name ? <span className="block truncate text-muted-foreground tabular-nums">{showPhone(lead.phone)}</span> : null}
              </TableCell>
              <TableCell>{lead.sourceLabel}</TableCell>
              <TableCell>
                <Badge variant="secondary">{lead.statusLabel}</Badge>
              </TableCell>
              <TableCell className="max-w-44 truncate max-md:hidden">{lead.inCharge ?? "—"}</TableCell>
              <TableCell className="max-w-40 truncate max-lg:hidden">{lead.country || "—"}</TableCell>
              <TableCell className="text-right text-muted-foreground max-md:hidden">{formatDateTime(lead.createdAt)}</TableCell>
              <TableCell>
                <Button asChild variant="ghost" size="icon-lg">
                  <Link
                    href={lead.chatId ? `/inbox?chat=${lead.chatId}` : `/inbox?new=${encodeURIComponent(lead.phone)}`}
                    aria-label={`Message ${lead.name || showPhone(lead.phone)} on WhatsApp`}
                    title="Message on WhatsApp"
                  >
                    <MessageCircleIcon />
                  </Link>
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  )
}

export function LeadsListSkeleton() {
  return <Skeleton className="h-96 w-full rounded-xl" />
}
