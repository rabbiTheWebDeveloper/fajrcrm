import { findConversation } from "@/features/inbox/queries"
import { ApiError, parseId, withUser } from "@/lib/api"
import { WaMessageModel } from "@/model/wa-message-model"
import { dbConnect } from "@/service/mongo"
import { EvolutionError } from "@/service/whatsapp/evolution"
import { clientFor } from "@/service/whatsapp/numbers"

/** Types a browser only displays or plays. Everything else is a download, so a file can never run as a page. */
const INLINE = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|3gpp|webm|quicktime)|audio\/[\w.+-]+)$/

export function GET(request: Request, ctx: RouteContext<"/api/inbox/messages/[id]/media">) {
  return withUser(request, async (user) => {
    const id = parseId((await ctx.params).id, "message")
    await dbConnect()
    const message = await WaMessageModel.findOne({ _id: id, deletedAt: null }).select("conversation instance keyId media").lean()
    if (!message?.keyId || !message.media) throw new ApiError(404, "This file does not exist.")
    await findConversation(user, String(message.conversation))

    const client = await clientFor(message.instance)
    const media = await client.getMedia(message.keyId).catch((error) => {
      if (error instanceof EvolutionError && error.reason === "rejected") return null
      throw error
    })
    if (!media?.base64) throw new ApiError(410, "WhatsApp no longer has this file. Ask for it again.")

    const type = (message.media.mimetype || media.mimetype).split(";")[0].trim().toLowerCase()
    const name = message.media.fileName || media.fileName || "file"
    return new Response(new Uint8Array(Buffer.from(media.base64, "base64")), {
      headers: {
        "content-type": INLINE.test(type) ? type : "application/octet-stream",
        "content-disposition": `${INLINE.test(type) ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "cache-control": "private, max-age=604800, immutable",
      },
    })
  })
}
