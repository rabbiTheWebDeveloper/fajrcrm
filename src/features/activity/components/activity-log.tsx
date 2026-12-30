import { HistoryIcon } from "lucide-react"
import Link from "next/link"

import { EmptyState } from "@/components/shared/empty-state"
import { PersonAvatar } from "@/components/shared/person-avatar"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { activityGroups, type ActivityGroup } from "@/lib/activity-text"
import { dayKey, formatDayHeading, formatTime } from "@/lib/format"

import { getActivity, getActivityPeople, type ActivityRow } from "../queries"
import { ActivityFilters } from "./activity-filters"

type ActivityLogProps = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const single = (value: string | string[] | undefined) => (typeof value === "string" && value ? value : undefined)

export async function ActivityLog({ searchParams }: ActivityLogProps) {
  const params = await searchParams
  const user = single(params.user)
  const group = single(params.group)
  const before = single(params.before)
  const [{ rows, next }, people] = await Promise.all([
    getActivity({ user, group: group as ActivityGroup | undefined, before }),
    getActivityPeople(),
  ])

  const days = new Map<string, ActivityRow[]>()
  for (const row of rows) {
    const key = dayKey(new Date(row.at))
    days.set(key, [...(days.get(key) ?? []), row])
  }
  const older = new URLSearchParams({ ...(user ? { user } : {}), ...(group ? { group } : {}), before: next ?? "" })
  const newest = new URLSearchParams({ ...(user ? { user } : {}), ...(group ? { group } : {}) })

  return (
    <>
      <ActivityFilters
        user={user ?? ""}
        group={group ?? ""}
        people={people}
        groups={Object.entries(activityGroups).map(([value, { label }]) => ({ value, label }))}
      />
      {rows.length === 0 ? (
        <EmptyState
          icon={HistoryIcon}
          title={user || group ? "Nothing matches these filters" : "No activity yet"}
          description={user || group ? "Pick another person or kind of activity." : "It fills up as the team works in the CRM."}
        />
      ) : (
        [...days.values()].map((day) => (
          <section key={day[0].id} className="flex flex-col gap-2">
            <h2 className="px-1 text-sm font-medium text-muted-foreground">{formatDayHeading(day[0].at)}</h2>
            <Card className="gap-0 divide-y py-0">
              {day.map((row) => (
                <div key={row.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <PersonAvatar name={row.userName} />
                  <p className="min-w-0 flex-1 wrap-anywhere">
                    <span className="font-medium">{row.userName}</span>{" "}
                    {row.conversationId ? (
                      <Link href={`/inbox?chat=${row.conversationId}`} className="hover:underline">
                        {row.text}
                      </Link>
                    ) : (
                      row.text
                    )}
                  </p>
                  <time dateTime={row.at} className="shrink-0 text-muted-foreground tabular-nums">
                    {formatTime(row.at)}
                  </time>
                </div>
              ))}
            </Card>
          </section>
        ))
      )}
      <div className="flex justify-center gap-2">
        {before ? (
          <Button asChild variant="ghost">
            <Link href={`/activity?${newest}`}>Back to newest</Link>
          </Button>
        ) : null}
        {next ? (
          <Button asChild variant="outline">
            <Link href={`/activity?${older}`}>Show older</Link>
          </Button>
        ) : null}
      </div>
    </>
  )
}

export function ActivityLogSkeleton() {
  return (
    <>
      <Skeleton className="h-8 w-80 max-w-full" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </>
  )
}
