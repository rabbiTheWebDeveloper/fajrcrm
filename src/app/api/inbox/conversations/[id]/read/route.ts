import { z } from "zod"

import { markRead } from "@/features/inbox/mutations"
import { parseId, withUser } from "@/lib/api"

const schema = z.object({ messageIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).min(1).max(500) })

export function POST(request: Request, ctx: RouteContext<"/api/inbox/conversations/[id]/read">) {
  return withUser(request, async (user) => {
    const id = parseId((await ctx.params).id)
    const { messageIds } = schema.parse(await request.json().catch(() => ({})))
    return { read: await markRead(user, id, messageIds) }
  })
}
