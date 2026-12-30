import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDateTime } from "@/lib/format"

import { getDashboard } from "../queries"

export async function Overview() {
  const data = await getDashboard()
  const figures = [
    { label: "Unread chats", value: data.unreadChats, note: "now" },
    { label: "Chats to answer", value: data.waitingChats, note: "now, customer wrote last" },
    { label: "Messages received", value: data.receivedToday, note: "today" },
    { label: "Messages sent", value: data.sentToday, note: "today, phone included" },
  ]

  return (
    <>
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {figures.map((figure) => (
          <Card key={figure.label} className="gap-1 px-4">
            <dt className="text-sm font-medium">{figure.label}</dt>
            <dd>
              <span className="block text-3xl font-semibold tracking-tight">{figure.value.toLocaleString("en-US")}</span>
              <span className="text-sm text-muted-foreground">{figure.note}</span>
            </dd>
          </Card>
        ))}
      </dl>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Team today</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="text-right">
                  <span className="md:hidden">Read</span>
                  <span className="max-md:hidden">Messages read</span>
                </TableHead>
                <TableHead className="text-right">
                  <span className="md:hidden">Sent</span>
                  <span className="max-md:hidden">Messages sent</span>
                </TableHead>
                <TableHead className="text-right max-md:hidden">Chats answered</TableHead>
                <TableHead className="text-right max-md:hidden">Last active</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.team.map((member) => (
                <TableRow key={member.id}>
                  <TableCell className="font-medium whitespace-normal">{member.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{member.read}</TableCell>
                  <TableCell className="text-right tabular-nums">{member.sent}</TableCell>
                  <TableCell className="text-right tabular-nums max-md:hidden">{member.chats}</TableCell>
                  <TableCell className="text-right text-muted-foreground max-md:hidden">
                    {member.lastSeenAt ? formatDateTime(member.lastSeenAt) : "Not signed in"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  )
}

export function OverviewSkeleton() {
  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-28 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </>
  )
}
