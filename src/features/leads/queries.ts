import "server-only"

import type { LeadStage } from "@/config/crm"
import { getPeople } from "@/service/people"

/** Leads are WhatsApp contacts that were given a lead stage. */
export function getLeads({ stage, page }: { stage?: LeadStage; page: number }) {
  return getPeople({ stage, leadsOnly: true, page })
}
