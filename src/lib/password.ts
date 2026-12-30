import { z } from "zod"

export const PASSWORD_HINT = "At least 10 characters."

/** bcrypt only uses the first 72 bytes, so longer passwords would give false confidence. */
export const newPasswordSchema = z
  .string()
  .min(10, "Use at least 10 characters.")
  .refine((value) => new TextEncoder().encode(value).length <= 72, "Use a shorter password.")
