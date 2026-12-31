import type { NextRequest } from "next/server"

import { withUser } from "@/lib/api"
import { normalizePhone } from "@/lib/phone"
import { findErpLead, isErpReady } from "@/service/erp"

/** Is this number already a lead? `ready` is false while the ERP is not connected. */
export function GET(request: NextRequest) {
  return withUser(request, async () => {
    if (!isErpReady()) return { ready: false, lead: null }
    const phone = normalizePhone(request.nextUrl.searchParams.get("phone") ?? "")
    return { ready: true, lead: phone ? await findErpLead(phone) : null }
  })
}
