import Link from "next/link"

import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { leadStageLabels } from "@/config/crm"
import { formatDateTime } from "@/lib/format"
import type { PersonRow } from "@/service/people"

export function PeopleTable({ rows }: { rows: PersonRow[] }) {
  const showVia = rows.some((person) => person.via)

  return (
    <Card className="py-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead className="max-sm:hidden">Number</TableHead>
            {showVia ? <TableHead className="max-lg:hidden">Writes to</TableHead> : null}
            <TableHead>Lead stage</TableHead>
            <TableHead className="max-lg:hidden">Email</TableHead>
            <TableHead className="max-md:hidden">Assigned to</TableHead>
            <TableHead className="text-right max-md:hidden">Last message</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((person) => (
            <TableRow key={person.id}>
              <TableCell className="max-w-60">
                <Link href={`/inbox?chat=${person.id}`} className="block truncate font-medium text-link hover:underline">
                  {person.name}
                </Link>
              </TableCell>
              <TableCell className="tabular-nums max-sm:hidden">{person.phone ?? "Hidden"}</TableCell>
              {showVia ? <TableCell className="max-w-40 truncate max-lg:hidden">{person.via ?? "—"}</TableCell> : null}
              <TableCell>{person.stage ? <Badge variant="secondary">{leadStageLabels[person.stage]}</Badge> : "—"}</TableCell>
              <TableCell className="max-w-52 truncate max-lg:hidden">{person.email ?? "—"}</TableCell>
              <TableCell className="max-md:hidden">{person.assignedTo ?? "—"}</TableCell>
              <TableCell className="text-right text-muted-foreground max-md:hidden">
                {person.lastMessageAt ? formatDateTime(person.lastMessageAt) : "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  )
}
