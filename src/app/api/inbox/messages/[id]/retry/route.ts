import { retryMessage } from "@/features/inbox/mutations"
import { parseId, withUser } from "@/lib/api"

export function POST(request: Request, ctx: RouteContext<"/api/inbox/messages/[id]/retry">) {
  return withUser(request, async (user) => retryMessage(user, parseId((await ctx.params).id, "message")))
}
