import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"

import { PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { ClaimForm } from "@/features/auth/components/claim-form"
import { hasSuperAdmin, requireAdmin } from "@/lib/session"

export const metadata: Metadata = { title: "Become super admin" }

async function Claim() {
  await requireAdmin()
  if (await hasSuperAdmin()) redirect("/super-admin/users")
  return <ClaimForm />
}

export default function ClaimPage() {
  return (
    <>
      <PageHeader
        title="Become super admin"
        description="Nobody has this role yet. The super admin manages all users, passwords and WhatsApp numbers."
      />
      <Suspense fallback={<Skeleton className="h-48 w-full max-w-lg rounded-xl" />}>
        <Claim />
      </Suspense>
    </>
  )
}
