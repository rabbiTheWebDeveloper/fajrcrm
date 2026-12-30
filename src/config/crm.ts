/** Where a contact is in the sales process. No stage means they are not a lead. */
export const leadStages = ["new", "contacted", "qualified", "won", "lost"] as const

export type LeadStage = (typeof leadStages)[number]

export const leadStageLabels: Record<LeadStage, string> = {
  new: "New",
  contacted: "Contacted",
  qualified: "Qualified",
  won: "Won",
  lost: "Lost",
}
