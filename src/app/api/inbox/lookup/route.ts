import type { NextRequest } from "next/server"

import { lookUpPerson } from "@/features/inbox/mutations"
import { withUser } from "@/lib/api"

export function GET(request: NextRequest) {
  return withUser(request, (user) => {
    const params = request.nextUrl.searchParams
    return lookUpPerson(user, { phone: params.get("phone") ?? "", numberId: params.get("number") ?? undefined })
  })
}
