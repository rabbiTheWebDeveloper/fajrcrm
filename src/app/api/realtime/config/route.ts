import { withUser } from "@/lib/api"
import { getRealtimeConfig } from "@/lib/realtime"

/** Asked for by the browser at run time, so the values are not frozen into the build. */
export function GET(request: Request) {
  return withUser(request, async () => ({ config: getRealtimeConfig() }))
}
