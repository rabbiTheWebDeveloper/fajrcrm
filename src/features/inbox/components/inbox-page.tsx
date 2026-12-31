import { redirect } from "next/navigation"

import { inboxLabels, type InboxView } from "@/config/crm"
import { requireUser } from "@/lib/session"

import { InboxScreen } from "./inbox-screen"

/** One inbox for the signed-in teammate. Without a view it shows all chats. */
export async function InboxPage({ view }: { view: InboxView | null }) {
  const user = await requireUser()
  if (view && !user.inboxes.includes(view)) redirect("/inbox")
  return (
    <>
      <h1 className="sr-only">{view ? `Inbox: ${inboxLabels[view]}` : "Inbox"}</h1>
      <InboxScreen
        view={view}
        user={{ id: user.id, name: user.name, inboxes: user.inboxes, canManageNumbers: user.role === "super-admin" }}
      />
    </>
  )
}
