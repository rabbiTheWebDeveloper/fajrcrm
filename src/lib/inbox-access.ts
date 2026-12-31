import { inboxViews, type InboxCategory, type InboxView } from "@/config/crm"

/**
 * The inboxes someone may open. Admins see all of them. Agents see what a super admin picked for them;
 * accounts from before this could be picked have nothing stored, and see everything until someone does.
 */
export function resolveInboxes(role: "super-admin" | "admin" | "agent", stored: readonly string[] | null | undefined): InboxView[] {
  if (role !== "agent" || !stored) return [...inboxViews]
  return inboxViews.filter((view) => stored.includes(view))
}

type WithInboxes = { inboxes: readonly InboxView[] }

export const canSeeInbox = (user: WithInboxes, category: string | null | undefined): boolean =>
  user.inboxes.some((view) => view === (category ?? "unsorted"))

/** Limits a query on chats to the ones this person may see. Belongs in every query whose result people get to see. */
export function visibleChats(user: WithInboxes): { category?: { $in: (InboxCategory | null)[] } } {
  if (user.inboxes.length === inboxViews.length) return {}
  return { category: { $in: user.inboxes.map((view) => (view === "unsorted" ? null : view)) } }
}
