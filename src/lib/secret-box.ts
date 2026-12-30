import "server-only"

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto"

/** Encrypts values kept in the database, so a copy of the database alone does not give access to WhatsApp. */
function getKey(): Buffer {
  const secret = process.env.EVOLUTION_WEBHOOK_SECRET
  if (!secret) throw new Error("EVOLUTION_WEBHOOK_SECRET is missing")
  return createHash("sha256").update(`crm-secret-box:${secret}`).digest()
}

export function seal(value: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", getKey(), iv)
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()])
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64url")).join(".")
}

/** Null when it was sealed with another secret or changed since. */
export function unseal(sealed: string): string | null {
  try {
    const [iv, tag, data] = sealed.split(".").map((part) => Buffer.from(part, "base64url"))
    const decipher = createDecipheriv("aes-256-gcm", getKey(), iv, { authTagLength: 16 })
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8")
  } catch {
    return null
  }
}
