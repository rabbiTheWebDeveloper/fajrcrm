import type { Metadata } from "next"
import { ContactIcon } from "lucide-react"

import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Contacts" }

export default function ContactsPage() {
  return (
    <>
      <PageHeader title="Contacts" description="Customers and companies you work with." />
      <EmptyState
        icon={ContactIcon}
        title="No contacts yet"
        description="People you add will show up here."
      />
    </>
  )
}
