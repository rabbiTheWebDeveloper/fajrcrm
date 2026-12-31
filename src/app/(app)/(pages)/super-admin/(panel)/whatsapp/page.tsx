import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/shared/page-header"
import { AddNumberDialog } from "@/features/connection/components/add-number-dialog"
import { NumberList, NumberListSkeleton } from "@/features/connection/components/number-list"
import { requireSuperAdmin } from "@/lib/session"
import { evolutionServer } from "@/service/whatsapp/evolution"

export const metadata: Metadata = { title: "WhatsApp numbers" }

async function AddNumber() {
  await requireSuperAdmin()
  return <AddNumberDialog canCreate={evolutionServer.canCreate()} />
}

export default function WhatsAppNumbersPage() {
  return (
    <>
      <PageHeader
        title="WhatsApp numbers"
        description="Each number can send its new chats to its own inbox."
        actions={
          <Suspense fallback={null}>
            <AddNumber />
          </Suspense>
        }
      />
      <Suspense fallback={<NumberListSkeleton />}>
        <NumberList />
      </Suspense>
    </>
  )
}
