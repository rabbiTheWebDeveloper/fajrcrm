"use client"

import { useRouter } from "next/navigation"
import { useOptimistic, useTransition } from "react"

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"

const ALL = "all"

type ActivityFiltersProps = {
  user: string
  group: string
  people: { id: string; name: string }[]
  groups: { value: string; label: string }[]
}

export function ActivityFilters({ user, group, people, groups }: ActivityFiltersProps) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [shown, setShown] = useOptimistic({ user, group })

  function apply(next: { user: string; group: string }) {
    const params = new URLSearchParams()
    if (next.user) params.set("user", next.user)
    if (next.group) params.set("group", next.group)
    startTransition(() => {
      setShown(next)
      router.replace(`/activity${params.size ? `?${params}` : ""}`)
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={shown.user || ALL} onValueChange={(value) => apply({ ...shown, user: value === ALL ? "" : value })}>
        <SelectTrigger aria-label="Person" className="min-w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Everyone</SelectItem>
          {people.map((person) => (
            <SelectItem key={person.id} value={person.id}>
              {person.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={shown.group || ALL} onValueChange={(value) => apply({ ...shown, group: value === ALL ? "" : value })}>
        <SelectTrigger aria-label="Kind of activity" className="min-w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>All activity</SelectItem>
          {groups.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {pending ? <Spinner /> : null}
    </div>
  )
}
