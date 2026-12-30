import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { ContactsList } from "@/features/contacts/components/contacts-list"

export const metadata: Metadata = { title: "Contacts" }

export default function ContactsPage({ searchParams }: PageProps<"/contacts">) {
  return (
    <>
      <PageHeader title="Contacts" description="Everyone who has a WhatsApp chat with us." />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <ContactsList searchParams={searchParams} />
      </Suspense>
    </>
  )
}
