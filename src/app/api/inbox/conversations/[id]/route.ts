import { updateConversation } from "@/features/inbox/mutations"
import { findConversation, toConversationItem } from "@/features/inbox/queries"
import { parseId, withUser } from "@/lib/api"

export function GET(request: Request, ctx: RouteContext<"/api/inbox/conversations/[id]">) {
  return withUser(request, async (user) => toConversationItem(await findConversation(user, parseId((await ctx.params).id))))
}

export function PATCH(request: Request, ctx: RouteContext<"/api/inbox/conversations/[id]">) {
  return withUser(request, async (user) =>
    updateConversation(user, parseId((await ctx.params).id), await request.json().catch(() => ({})))
  )
}
