import type { NextRequest } from "next/server"

import { toInboxView } from "@/config/crm"
import { startConversation } from "@/features/inbox/mutations"
import { getConversations } from "@/features/inbox/queries"
import { inboxFilters, type InboxFilter } from "@/features/inbox/types"
import { withUser } from "@/lib/api"

export function GET(request: NextRequest) {
  return withUser(request, (user) => {
    const params = request.nextUrl.searchParams
    const filter = params.get("filter") as InboxFilter
    return getConversations(user, {
      view: toInboxView(params.get("inbox")),
      filter: inboxFilters.includes(filter) ? filter : "all",
      search: (params.get("q") ?? "").trim().slice(0, 100),
      number: params.get("number")?.slice(0, 100) || null,
      cursor: params.get("cursor"),
    })
  })
}

export function POST(request: NextRequest) {
  return withUser(request, async (user) => startConversation(user, await request.json().catch(() => ({}))))
}
