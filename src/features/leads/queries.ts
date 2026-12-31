import "server-only"

import type { LeadStage } from "@/config/crm"
import { visibleChats } from "@/lib/inbox-access"
import { normalizePhone } from "@/lib/phone"
import { requireUser } from "@/lib/session"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { getErpLeadOptions, listErpLeads } from "@/service/erp"
import { getPeople } from "@/service/people"

/** Chats that were given a stage in the inbox. */
export function getChatLeads({ stage, page }: { stage?: LeadStage; page: number }) {
  return getPeople({ stage, leadsOnly: true, page })
}

/** Leads write their number in many ways. The part after the country code and the 0 is the same in all of them. */
function toSearch(search: string): string {
  const digits = normalizePhone(search)
  return digits?.startsWith("880") ? digits.slice(3) : (digits ?? search)
}

export async function getLeads(filter: { page: number; status?: string; source?: string; search: string }) {
  const user = await requireUser()
  const [page, options] = await Promise.all([
    listErpLeads({ ...filter, search: toSearch(filter.search) }),
    getErpLeadOptions(),
  ])

  const phones = page.leads.map((lead) => normalizePhone(lead.phone))
  const chats = await WaConversationModel.find({ ...visibleChats(user), phone: { $in: phones.filter((phone) => phone !== null) } })
    .sort({ lastMessageAt: 1 })
    .select("phone")
    .lean()
  // Someone can write to several of our numbers: the latest chat wins.
  const chatByPhone = new Map(chats.map((chat) => [chat.phone, String(chat._id)]))
  return {
    ...page,
    options,
    rows: page.leads.map((lead, index) => ({ ...lead, chatId: chatByPhone.get(phones[index]) ?? null })),
  }
}
