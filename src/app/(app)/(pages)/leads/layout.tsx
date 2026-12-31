import { ExternalLinkIcon } from "lucide-react"
import { Suspense } from "react"

import { LinkTabs } from "@/components/shared/link-tabs"
import { PageHeader } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { AddLeadButton } from "@/features/leads/components/add-lead-button"
import { requireUser } from "@/lib/session"
import { getErpLeadsUrl, isErpReady } from "@/service/erp"

const tabs = [
  { title: "All leads", href: "/leads" },
  { title: "Chats by stage", href: "/leads/chats" },
]

async function LeadActions() {
  await requireUser()
  if (!isErpReady()) return null
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild size="lg" variant="outline">
        <a href={getErpLeadsUrl()} target="_blank" rel="noreferrer">
          <ExternalLinkIcon />
          Open in ERP
        </a>
      </Button>
      <AddLeadButton />
    </div>
  )
}

export default function LeadsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageHeader
        title="Leads"
        description="People who may become students. Shared with the ERP."
        actions={
          <Suspense fallback={null}>
            <LeadActions />
          </Suspense>
        }
      />
      <Suspense fallback={<Skeleton className="h-10 w-64 rounded-xl" />}>
        <LinkTabs label="Leads" items={tabs} />
      </Suspense>
      {children}
    </>
  )
}
