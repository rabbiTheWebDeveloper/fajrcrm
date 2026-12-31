import { getChatEvents } from "@/features/inbox/queries"
import { parseId, withUser } from "@/lib/api"

export function GET(request: Request, ctx: RouteContext<"/api/inbox/conversations/[id]/events">) {
  return withUser(request, async (user) => getChatEvents(user, parseId((await ctx.params).id)))
}
