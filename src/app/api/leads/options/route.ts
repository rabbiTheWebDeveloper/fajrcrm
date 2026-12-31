import { withUser } from "@/lib/api"
import { getErpLeadOptions } from "@/service/erp"

export function GET(request: Request) {
  return withUser(request, () => getErpLeadOptions())
}
