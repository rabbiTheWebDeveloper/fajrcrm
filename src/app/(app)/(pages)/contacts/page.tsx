import { MessageCirclePlusIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { ContactsList } from "@/features/contacts/components/contacts-list"

export const metadata: Metadata = { title: "Contacts" }

export default function ContactsPage({ searchParams }: PageProps<"/contacts">) {
  return (
    <>
      <PageHeader
        title="Contacts"
        description="Everyone who has a WhatsApp chat with us."
        actions={
          <Button asChild>
            <Link href="/inbox?new=">
              <MessageCirclePlusIcon />
              New chat
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <ContactsList searchParams={searchParams} />
      </Suspense>
    </>
  )
}
