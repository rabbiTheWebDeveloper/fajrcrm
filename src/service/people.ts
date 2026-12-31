import "server-only"

import type { QueryFilter } from "mongoose"

import type { LeadStage } from "@/config/crm"
import { visibleChats } from "@/lib/inbox-access"
import { formatPhone, normalizePhone } from "@/lib/phone"
import { requireUser } from "@/lib/session"
import { WaConversationModel, type WaConversation } from "@/model/wa-conversation-model"

import { listNumbers } from "./whatsapp/numbers"
import { photoPath } from "./whatsapp/profiles"

const PAGE = 50

/** A person we chat with on WhatsApp, as contacts and leads show them. */
export type PersonRow = {
  id: string
  name: string
  photo: string | null
  /** Our number they write to. Null while there is only one. */
  via: string | null
  phone: string | null
  email: string | null
  stage: LeadStage | null
  assignedTo: string | null
  lastMessageAt: string | null
}

type PeopleFilter = { search?: string; stage?: LeadStage; leadsOnly?: boolean; page: number }

export async function getPeople({ search, stage, leadsOnly, page }: PeopleFilter): Promise<{ rows: PersonRow[]; total: number; pages: number }> {
  const conditions: QueryFilter<WaConversation> = visibleChats(await requireUser())
  if (stage) conditions.stage = stage
  else if (leadsOnly) conditions.stage = { $ne: null }
  if (search) {
    const pattern = new RegExp(search.slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
    const digits = normalizePhone(search) ?? search.replace(/\D/g, "").replace(/^0+/, "")
    conditions.$or = [
      { name: pattern },
      { pushName: pattern },
      { email: pattern },
      ...(digits.length >= 3 ? [{ phone: new RegExp(digits) }] : []),
    ]
  }

  const [numbers, docs, total] = await Promise.all([
    listNumbers(),
    WaConversationModel.find(conditions)
      .sort({ lastMessageAt: -1, _id: -1 })
      .skip((page - 1) * PAGE)
      .limit(PAGE)
      .lean<WaConversation[]>(),
    WaConversationModel.countDocuments(conditions),
  ])
  const labels = new Map(numbers.map((number) => [number._id, number.label]))
  return {
    total,
    pages: Math.max(1, Math.ceil(total / PAGE)),
    rows: docs.map((doc) => ({
      id: String(doc._id),
      name: doc.name || doc.pushName || (doc.phone ? formatPhone(doc.phone) : "Hidden number"),
      photo: photoPath(doc),
      via: labels.has(doc.instance) ? (labels.size > 1 ? (labels.get(doc.instance) ?? null) : null) : "Removed number",
      phone: doc.phone ? formatPhone(doc.phone) : null,
      email: doc.email || null,
      stage: (doc.stage as LeadStage | null) ?? null,
      assignedTo: doc.assignedTo?.name ?? null,
      lastMessageAt: doc.lastMessageAt?.toISOString() ?? null,
    })),
  }
}
