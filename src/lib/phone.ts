import { siteConfig } from "@/config/site"

/**
 * Turns what people type into WhatsApp digits: "01712-345678", "+880 1712 345678" and
 * "8801712345678" all become "8801712345678". Returns null when it can't be a phone number.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim()
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null

  let digits = trimmed.replace(/\D/g, "")
  if (trimmed.startsWith("+")) {
    // Already international.
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2)
  } else if (digits.startsWith("0")) {
    digits = siteConfig.countryCode + digits.slice(1)
  } else if (/^1[3-9]\d{8}$/.test(digits)) {
    digits = siteConfig.countryCode + digits
  }

  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null
}

/** Whether someone has finished typing. Bangladeshi numbers have a fixed length; for others there is no telling. */
export function isCompletePhone(digits: string): boolean {
  return !digits.startsWith("880") || /^8801[3-9]\d{8}$/.test(digits)
}

export function formatPhone(digits: string): string {
  const local = digits.match(/^880(1\d{3})(\d{6})$/)
  return local ? `+880 ${local[1]}-${local[2]}` : `+${digits}`
}
