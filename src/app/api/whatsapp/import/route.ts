import { z } from "zod"

import { ApiError, withUser } from "@/lib/api"
import { logActivity } from "@/service/activity"
import { importPage } from "@/service/whatsapp/sync"

const schema = z.object({ page: z.number().int().min(1).max(10_000) })

export function POST(request: Request) {
  return withUser(request, async (user) => {
    if (user.role !== "admin") throw new ApiError(403, "Only admins can import old messages.")
    const { page } = schema.parse(await request.json().catch(() => ({})))
    const progress = await importPage(page)
    if (progress.done) await logActivity({ type: "whatsapp.updated", user, detail: "imported old WhatsApp messages" })
    return progress
  })
}
