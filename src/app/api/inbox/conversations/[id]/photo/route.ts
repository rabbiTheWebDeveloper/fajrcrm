import { findConversation } from "@/features/inbox/queries"
import { ApiError, parseId, withUser } from "@/lib/api"
import { loadPhoto } from "@/service/whatsapp/profiles"

export function GET(request: Request, ctx: RouteContext<"/api/inbox/conversations/[id]/photo">) {
  return withUser(request, async (user) => {
    const photo = await loadPhoto(await findConversation(user, parseId((await ctx.params).id)))
    if (!photo) throw new ApiError(404, "There is no photo to show.")
    return new Response(photo.bytes, {
      headers: {
        "content-type": photo.type,
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "cache-control": "private, max-age=604800, immutable",
      },
    })
  })
}
