import { addLead } from "@/features/leads/mutations"
import { withUser } from "@/lib/api"

export function POST(request: Request) {
  return withUser(request, async (user) => addLead(user, await request.json().catch(() => ({}))))
}
