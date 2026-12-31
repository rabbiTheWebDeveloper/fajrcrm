import { NextResponse, type NextRequest } from "next/server"

import { SESSION_COOKIE } from "@/lib/session-cookie"

/**
 * Sends signed-out visitors straight to the login page. Only a quick check that a cookie exists: every page,
 * action and API route verifies the session itself.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next()

  const url = request.nextUrl.clone()
  const from = `${url.pathname}${url.search}`
  url.pathname = "/login"
  url.search = from === "/" || from === "/dashboard" ? "" : `?from=${encodeURIComponent(from)}`
  return NextResponse.redirect(url)
}

export const config = {
  // API routes answer with 401 themselves, and must stay out of here so large uploads are not cut off.
  matcher: ["/((?!api|login|forgot-password|setup|_next|.*\\..*).*)"],
}
