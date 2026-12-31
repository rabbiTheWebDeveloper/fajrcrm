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

/** The team that looks after a chat. Each has its own inbox at /inbox/<category>. */
export const inboxCategories = ["new-sales", "after-sales", "teacher-development"] as const

export type InboxCategory = (typeof inboxCategories)[number]

/** "unsorted" holds the chats nobody has put in a category yet. */
export const inboxViews = [...inboxCategories, "unsorted"] as const

export type InboxView = (typeof inboxViews)[number]

export const inboxLabels: Record<InboxView, string> = {
  "new-sales": "New sales",
  "after-sales": "After sales",
  "teacher-development": "Teacher development",
  unsorted: "Not sorted",
}

export const toInboxView = (value: string | null | undefined): InboxView | null =>
  inboxViews.find((view) => view === value) ?? null
