import "server-only"

import type { Lead } from "./types"

// TODO: read from the database or API once one is chosen.
export async function getLeads(): Promise<Lead[]> {
  return []
}
