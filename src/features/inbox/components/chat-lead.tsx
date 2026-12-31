"use client"

import { UserPlusIcon } from "lucide-react"
import { useSWRConfig } from "swr"

import { AddLeadDialog } from "@/components/shared/add-lead-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useErpLead } from "@/hooks/use-erp-lead"

import type { ConversationItem } from "../types"

/** Whether this person is a lead in the ERP, and the way to make them one. */
export function ChatLead({ conversation }: { conversation: ConversationItem }) {
  const { phone } = conversation
  const { data, error, isLoading } = useErpLead(phone)
  const { mutate } = useSWRConfig()
  if (data && !data.ready) return null

  return (
    <section aria-labelledby="erp-lead" className="flex flex-col gap-2">
      <h3 id="erp-lead" className="text-sm font-medium">
        ERP lead
      </h3>
      {isLoading ? <Skeleton className="h-9 w-full" /> : null}
      {error instanceof Error && !data ? <p className="text-sm text-muted-foreground">{error.message}</p> : null}
      {data?.lead ? (
        <div className="flex flex-col gap-1 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{data.lead.statusLabel}</Badge>
            From {data.lead.sourceLabel}
          </p>
          <p className="text-muted-foreground">
            {data.lead.inCharge ? `${data.lead.inCharge} is in charge` : "Nobody is in charge yet"}
          </p>
        </div>
      ) : data || !phone ? (
        <AddLeadDialog
          prefill={{
            phone,
            name: conversation.name || conversation.whatsappName,
            email: conversation.email,
            source: "whatsapp",
            conversationId: conversation.id,
          }}
          onAdded={() => {
            // The stage and the team activity of this chat changed too.
            void mutate(`/api/inbox/conversations/${conversation.id}`)
            void mutate(`/api/inbox/conversations/${conversation.id}/events`)
          }}
        >
          <Button variant="outline">
            <UserPlusIcon />
            Add as lead
          </Button>
        </AddLeadDialog>
      ) : null}
    </section>
  )
}
