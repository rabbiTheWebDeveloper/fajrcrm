import { INBOX_CHANNEL, VIEWING_CHANNEL_PREFIX } from "@/config/realtime"
import { findConversation } from "@/features/inbox/queries"
import { ApiError, withUser } from "@/lib/api"
import { getPusher } from "@/lib/realtime"

/** Signs a browser's request to listen to a channel. Teammates only. */
export function POST(request: Request) {
  return withUser(request, async (user) => {
    const pusher = getPusher()
    if (!pusher) throw new ApiError(404, "Live updates are not set up.")

    const form = new URLSearchParams(await request.text())
    const socketId = form.get("socket_id") ?? ""
    const channel = form.get("channel_name") ?? ""
    if (!/^\d+\.\d+$/.test(socketId)) throw new ApiError(400, "Unknown connection.")

    if (channel === INBOX_CHANNEL) return pusher.authorizeChannel(socketId, channel)
    if (new RegExp(`^${VIEWING_CHANNEL_PREFIX}[a-f\\d]{24}$`).test(channel)) {
      await findConversation(user, channel.slice(VIEWING_CHANNEL_PREFIX.length))
      return pusher.authorizeChannel(socketId, channel, { user_id: user.id, user_info: { name: user.name } })
    }
    throw new ApiError(403, "This channel is not part of the CRM.")
  })
}
