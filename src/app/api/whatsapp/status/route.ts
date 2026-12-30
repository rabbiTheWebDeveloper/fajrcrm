import type { NextRequest } from "next/server"

import { getConnectionStatus } from "@/features/connection/queries"
import { ApiError, withUser } from "@/lib/api"

export function GET(request: NextRequest) {
  return withUser(request, async (user) => {
    if (user.role !== "super-admin") throw new ApiError(403, "Only a super admin can manage WhatsApp.")
    return getConnectionStatus(request.nextUrl.searchParams.get("number") ?? "")
  })
}
