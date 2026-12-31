import type { NextRequest } from "next/server"

import { addNote, sendMessage } from "@/features/inbox/mutations"
import { getMessages } from "@/features/inbox/queries"
import { MAX_FILE_BYTES } from "@/features/inbox/types"
import { ApiError, parseId, withUser } from "@/lib/api"

export function GET(request: NextRequest, ctx: RouteContext<"/api/inbox/conversations/[id]/messages">) {
  return withUser(request, async (user) =>
    getMessages(user, parseId((await ctx.params).id), request.nextUrl.searchParams.get("cursor"))
  )
}

export function POST(request: NextRequest, ctx: RouteContext<"/api/inbox/conversations/[id]/messages">) {
  return withUser(request, async (user) => {
    const id = parseId((await ctx.params).id)
    // Refuse before reading a large upload into memory. The extra room is for the form around the file.
    if (Number(request.headers.get("content-length") ?? 0) > MAX_FILE_BYTES + 100_000) {
      throw new ApiError(413, "This file is larger than 16 MB. Send a smaller one.")
    }

    const form = await request.formData().catch(() => {
      throw new ApiError(400, "The message did not arrive in full. Try again.")
    })
    const value = (name: string) => {
      const entry = form.get(name)
      return typeof entry === "string" ? entry : ""
    }
    const base = { clientId: value("clientId"), text: value("text") }
    if (value("kind") === "note") return addNote(user, id, base)

    const entry = form.get("file")
    const file = entry instanceof File ? entry : undefined
    const isVoice = value("kind") === "voice" && file
    return sendMessage(user, id, {
      ...base,
      quotedId: value("quotedId") || undefined,
      file: isVoice ? undefined : file,
      voice: isVoice ? { file, seconds: Number(value("seconds")) || null } : undefined,
    })
  })
}
