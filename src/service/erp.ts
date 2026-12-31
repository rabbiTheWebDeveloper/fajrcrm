import "server-only"

/** Safe to show to the team: messages never contain the key. `status` is what our own API answers with. */
export class ErpError extends Error {
  constructor(
    message: string,
    readonly status = 502
  ) {
    super(message)
  }
}

export type Choice = { value: string; label: string }

/** A lead in the ERP, where all leads are kept. */
export type ErpLead = {
  id: string
  name: string
  /** As it was typed in the ERP. */
  phone: string
  email: string
  source: string
  sourceLabel: string
  status: string
  statusLabel: string
  country: string
  inCharge: string | null
  /** How often the same number was submitted again. */
  appliedAgain: number
  createdAt: string
}

export type ErpLeadOptions = { sources: Choice[]; statuses: Choice[]; people: Choice[] }

export type ErpLeadPage = {
  leads: ErpLead[]
  total: number
  totalPages: number
  statusCounts: Record<string, number>
  sourceCounts: Record<string, number>
}

export type NewErpLead = {
  clientNumber: string
  leadSource: string
  clientName: string
  clientEmail: string
  crmInChargeId: string | null
  note: string
  addedBy: { name: string; email: string }
}

const getServer = () => process.env.ERP_API_URL?.trim().replace(/\/+$/, "")

export const isErpReady = () => Boolean(getServer() && process.env.ERP_API_KEY?.trim())

/** Where people open the leads in the ERP itself. */
export const getErpLeadsUrl = () => `${getServer()}/lead`

async function call<T>(path: string, body?: unknown): Promise<T> {
  if (!isErpReady()) throw new ErpError("The ERP is not connected. Add ERP_API_URL and ERP_API_KEY to .env.")

  let response: Response
  try {
    response = await fetch(`${getServer()}/api/crm/leads${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        authorization: `Bearer ${process.env.ERP_API_KEY?.trim()}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      // A redirect would mean another address than the one set up, and the key must not follow it.
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new ErpError("Can't reach the ERP. Try again in a moment.")
  }

  const data = (await response.json().catch(() => null)) as (T & { message?: string }) | null
  if (response.ok && data) return data
  // An ERP without the lead API answers 401 as well, because it asks for a sign-in on addresses it does not know.
  if (response.status === 401) {
    throw new ErpError("The ERP refused the CRM. Check that its latest version is deployed, and that CRM_API_KEY there is the same as ERP_API_KEY here.")
  }
  // The ERP explains what is wrong with the details in words meant for its users.
  if (response.status === 400 && data?.message) throw new ErpError(data.message, 400)
  console.error("ERP API error", response.status, path.split("?")[0], data?.message)
  throw new ErpError(response.status === 503 && data?.message ? data.message : "The ERP could not do this. Try again.")
}

export function listErpLeads(filter: { page: number; status?: string; source?: string; search?: string }): Promise<ErpLeadPage> {
  const params = new URLSearchParams({ page: String(filter.page), limit: "50", sortBy: "createdAt" })
  if (filter.status) params.set("status", filter.status)
  if (filter.source) params.set("source", filter.source)
  if (filter.search) params.set("search", filter.search)
  return call(`?${params}`)
}

export async function findErpLead(phone: string): Promise<ErpLead | null> {
  return (await call<{ lead: ErpLead | null }>(`/check?number=${encodeURIComponent(phone)}`)).lead
}

export const getErpLeadOptions = () => call<ErpLeadOptions>("/options")

/** A number that is already a lead is not added twice: the ERP notes on that lead that they applied again. */
export const addErpLead = (lead: NewErpLead) => call<{ created: boolean; message: string; lead: ErpLead }>("", lead)
