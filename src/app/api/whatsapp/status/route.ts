import { getConnectionStatus } from "@/features/connection/queries"
import { ApiError, withUser } from "@/lib/api"

export function GET(request: Request) {
  return withUser(request, async (user) => {
    if (user.role !== "admin") throw new ApiError(403, "Only admins can manage WhatsApp.")
    return getConnectionStatus()
  })
}
