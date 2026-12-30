import { z } from "zod"

import { ApiError, withUser } from "@/lib/api"
import { logActivity } from "@/service/activity"
import { getNumber } from "@/service/whatsapp/numbers"
import { importPage } from "@/service/whatsapp/sync"

const schema = z.object({ numberId: z.string().min(1).max(100), page: z.number().int().min(1).max(10_000) })

export function POST(request: Request) {
  return withUser(request, async (user) => {
    if (user.role !== "super-admin") throw new ApiError(403, "Only a super admin can import old messages.")
    const { numberId, page } = schema.parse(await request.json().catch(() => ({})))
    const progress = await importPage(numberId, page)
    if (progress.done) await logActivity({ type: "whatsapp.updated", user, detail: `imported old messages from ${(await getNumber(numberId)).label}` })
    return progress
  })
}
