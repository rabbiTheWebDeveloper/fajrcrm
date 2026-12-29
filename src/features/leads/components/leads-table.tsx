import { UserPlusIcon } from "lucide-react"

import { EmptyState } from "@/components/shared/empty-state"
import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

import { getLeads } from "../queries"

export async function LeadsTable() {
  const leads = await getLeads()

  if (leads.length === 0) {
    return (
      <EmptyState
        icon={UserPlusIcon}
        title="No leads yet"
        description="New leads will show up here."
      />
    )
  }

  return (
    <Card className="py-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Email</TableHead>
            <TableHead>Phone</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {leads.map((lead) => (
            <TableRow key={lead.id}>
              <TableCell className="font-medium">{lead.name}</TableCell>
              <TableCell>{lead.email ?? "—"}</TableCell>
              <TableCell>{lead.phone ?? "—"}</TableCell>
              <TableCell>
                <Badge variant="secondary" className="capitalize">
                  {lead.status}
                </Badge>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  )
}

export function LeadsTableSkeleton() {
  return <Skeleton className="h-64 w-full rounded-xl" />
}
