/** An error whose message can be shown as it is. */
export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, init)
  } catch {
    throw new RequestError("No connection. Check your internet, then try again.", 0)
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null
  if (response.status === 401) {
    // Signed out in the meantime, or switched off by an admin. A full load also drops everything kept in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/login?from=${encodeURIComponent(window.location.pathname + window.location.search)}`)
  }
  if (!response.ok || data === null) {
    throw new RequestError(data?.error ?? "Something went wrong. Try again.", response.status)
  }
  return data
}

export const sendJson = <T>(url: string, method: "POST" | "PATCH", body?: unknown) =>
  request<T>(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  })
