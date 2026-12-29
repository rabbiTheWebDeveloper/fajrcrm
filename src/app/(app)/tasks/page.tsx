import type { Metadata } from "next"
import { ListTodoIcon } from "lucide-react"

import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Tasks" }

export default function TasksPage() {
  return (
    <>
      <PageHeader title="Tasks" description="Follow-ups and to-dos." />
      <EmptyState
        icon={ListTodoIcon}
        title="No tasks yet"
        description="Follow-ups you add will show up here."
      />
    </>
  )
}
