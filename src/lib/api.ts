import "server-only"

import { connection } from "next/server"
import { z } from "zod"

import { getCurrentUser, type CurrentUser } from "@/lib/session"
import { ErpError } from "@/service/erp"
import { EvolutionError } from "@/service/whatsapp/evolution"

/** An error whose message is meant for the person using the app. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin")
  if (!origin) return true
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host")
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

/** Wraps a route handler: signed-in teammates only, JSON in and out, readable errors. */
export async function withUser(
  request: Request,
  handler: (user: CurrentUser) => Promise<unknown>
): Promise<Response> {
  // Every answer depends on who asks. Said here, outside the try block, so the build does not try to prerender it.
  await connection()
  try {
    if (request.method !== "GET" && !isSameOrigin(request)) throw new ApiError(403, "This request came from another site.")

    const user = await getCurrentUser()
    if (!user) throw new ApiError(401, "You are signed out. Sign in again.")

    const result = await handler(user)
    return result instanceof Response ? result : Response.json(result ?? { ok: true })
  } catch (error) {
    if (error instanceof ApiError) return Response.json({ error: error.message }, { status: error.status })
    if (error instanceof ErpError) return Response.json({ error: error.message }, { status: error.status })
    if (error instanceof EvolutionError) return Response.json({ error: error.message }, { status: 502 })
    if (error instanceof z.ZodError) {
      return Response.json({ error: error.issues[0]?.message ?? "Check what you entered." }, { status: 400 })
    }
    console.error("API error", error)
    return Response.json({ error: "Something went wrong on our side. Try again." }, { status: 500 })
  }
}

const objectId = z.string().regex(/^[a-f\d]{24}$/i)

export function parseId(value: string, what = "conversation"): string {
  const result = objectId.safeParse(value)
  if (!result.success) throw new ApiError(404, `This ${what} does not exist.`)
  return result.data
}
