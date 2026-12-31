import { after } from "next/server"

import { updateConversation } from "@/features/inbox/mutations"
import { findConversation, toConversationItem } from "@/features/inbox/queries"
import { parseId, withUser } from "@/lib/api"
import { refreshPhoto } from "@/service/whatsapp/profiles"

export function GET(request: Request, ctx: RouteContext<"/api/inbox/conversations/[id]">) {
  return withUser(request, async (user) => {
    const conversation = await findConversation(user, parseId((await ctx.params).id))
    after(() => refreshPhoto(conversation).catch((error) => console.error("Photo not refreshed", error)))
    return toConversationItem(conversation)
  })
}

export function PATCH(request: Request, ctx: RouteContext<"/api/inbox/conversations/[id]">) {
  return withUser(request, async (user) =>
    updateConversation(user, parseId((await ctx.params).id), await request.json().catch(() => ({})))
  )
}
