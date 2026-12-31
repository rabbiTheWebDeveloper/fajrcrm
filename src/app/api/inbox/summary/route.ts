import { after } from "next/server"

import { getSummary } from "@/features/inbox/queries"
import { withUser } from "@/lib/api"
import { pullRecent } from "@/service/whatsapp/sync"

export function GET(request: Request) {
  return withUser(request, async (user) => {
    // Open browsers ask for this regularly, which also keeps the inbox up to date without the webhook.
    after(() => pullRecent().catch((error) => console.error("Pull failed", error)))
    return getSummary(user)
  })
}
