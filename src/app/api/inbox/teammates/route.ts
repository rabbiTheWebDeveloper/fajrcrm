import { getTeammates } from "@/features/inbox/queries"
import { withUser } from "@/lib/api"

export function GET(request: Request) {
  return withUser(request, () => getTeammates())
}
