import "server-only"

import { randomInt } from "node:crypto"

import bcrypt from "bcryptjs"

import { CrmResetCodeModel } from "@/model/crm-reset-code-model"

export const RESET_CODE_MINUTES = 10
const MAX_TRIES = 5
// Compared against when there is no code, so the answer takes as long as for a wrong one.
const DUMMY_HASH = "$2b$10$n5r5DzOnoCfufD35Zqroeu1FY7d5p/K.78XZXC7ozJYusAoJPyoce"

export async function createResetCode(userId: string): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0")
  const values = {
    codeHash: await bcrypt.hash(code, 10),
    attempts: 0,
    expiresAt: new Date(Date.now() + RESET_CODE_MINUTES * 60_000),
  }
  await CrmResetCodeModel.updateOne({ user: userId }, { $set: values }, { upsert: true })
  return code
}

/** True once per code. Every try counts before it is checked, so many at the same moment don't get extra guesses. */
export async function takeResetCode(userId: string | null, code: string): Promise<boolean> {
  const doc = userId
    ? await CrmResetCodeModel.findOneAndUpdate(
        { user: userId, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_TRIES } },
        { $inc: { attempts: 1 } }
      ).lean()
    : null
  const matches = await bcrypt.compare(code, doc?.codeHash ?? DUMMY_HASH)
  if (!doc || !matches) return false
  return (await CrmResetCodeModel.deleteOne({ _id: doc._id, codeHash: doc.codeHash })).deletedCount === 1
}
