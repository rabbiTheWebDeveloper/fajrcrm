"use client"

import useSWR from "swr"

import { request } from "@/lib/fetcher"
import type { ErpLead } from "@/service/erp"

export const erpLeadKey = (phone: string) => `/api/leads/check?phone=%2B${phone}`

/** The lead with this phone number (digits), if there is one. `ready` is false while the ERP is not connected. */
export function useErpLead(phone: string | null) {
  return useSWR(phone ? erpLeadKey(phone) : null, request<{ ready: boolean; lead: ErpLead | null }>, {
    revalidateOnFocus: false,
  })
}
