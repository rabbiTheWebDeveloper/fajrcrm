import { Suspense } from "react"

import { LinkTabs } from "@/components/shared/link-tabs"
import { Skeleton } from "@/components/ui/skeleton"

const tabs = [
  { title: "Users", href: "/super-admin/users" },
  { title: "WhatsApp numbers", href: "/super-admin/whatsapp" },
]

export default function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={<Skeleton className="h-10 w-64 rounded-xl" />}>
        <LinkTabs label="Super admin" items={tabs} />
      </Suspense>
      {children}
    </>
  )
}
