import { PersonAvatar } from "@/components/shared/person-avatar"
import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { inboxLabels, inboxViews } from "@/config/crm"
import { formatDateTime } from "@/lib/format"
import { requireSuperAdmin } from "@/lib/session"
import { cn } from "@/lib/utils"

import { getTeam } from "../queries"
import { roleLabels } from "../types"
import { MemberMenu } from "./member-menu"

export async function TeamTable() {
  const admin = await requireSuperAdmin()
  const team = await getTeam()

  return (
    <Card className="py-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Role</TableHead>
            <TableHead className="max-lg:hidden">Inboxes</TableHead>
            <TableHead className="max-md:hidden">Last active</TableHead>
            <TableHead>
              <span className="sr-only">Options</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {team.map((member) => (
            <TableRow key={member.id} className={cn(!member.active && "text-muted-foreground")}>
              <TableCell>
                <div className="flex items-center gap-3">
                  <PersonAvatar name={member.name} className="max-sm:hidden" />
                  <div className="min-w-0">
                    <p className="font-medium">
                      {member.name}
                      {member.id === admin.id ? <span className="font-normal text-muted-foreground"> (you)</span> : null}
                    </p>
                    <p className="text-muted-foreground wrap-anywhere">{[member.email, member.phone].filter(Boolean).join(" · ")}</p>
                  </div>
                </div>
              </TableCell>
              <TableCell>
                {member.active ? (
                  <Badge variant="secondary">{roleLabels[member.role]}</Badge>
                ) : (
                  <Badge variant="outline">Access off</Badge>
                )}
              </TableCell>
              <TableCell className="whitespace-normal max-lg:hidden">
                {member.inboxes.length === inboxViews.length ? "All" : member.inboxes.map((view) => inboxLabels[view]).join(", ")}
              </TableCell>
              <TableCell className="max-md:hidden">
                {member.lastSeenAt || member.lastLoginAt
                  ? formatDateTime((member.lastSeenAt ?? member.lastLoginAt) as string)
                  : "Never signed in"}
              </TableCell>
              <TableCell className="text-right">
                <MemberMenu member={member} isSelf={member.id === admin.id} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  )
}

export function TeamTableSkeleton() {
  return <Skeleton className="h-64 w-full rounded-xl" />
}
