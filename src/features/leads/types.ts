export const leadStatuses = ["new", "contacted", "qualified", "lost"] as const

export type LeadStatus = (typeof leadStatuses)[number]

export type Lead = {
  id: string
  name: string
  email: string | null
  phone: string | null
  status: LeadStatus
}
