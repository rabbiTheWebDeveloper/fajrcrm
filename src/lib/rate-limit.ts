import "server-only"

import { RateLimitModel } from "@/model/rate-limit-model"
import { dbConnect } from "@/service/mongo"

/** Counts one attempt. Returns false once `limit` is passed within the window. */
export async function takeAttempt(key: string, limit: number, windowMs: number): Promise<boolean> {
  await dbConnect()
  const now = new Date()
  const count = async () => {
    const doc = await RateLimitModel.findOneAndUpdate(
      { key },
      [
        {
          $set: {
            key,
            count: { $cond: [{ $gt: ["$expiresAt", now] }, { $add: [{ $ifNull: ["$count", 0] }, 1] }, 1] },
            expiresAt: { $cond: [{ $gt: ["$expiresAt", now] }, "$expiresAt", new Date(now.getTime() + windowMs)] },
          },
        },
      ],
      { upsert: true, returnDocument: "after", updatePipeline: true }
    ).lean()
    return doc?.count ?? 1
  }

  try {
    return (await count()) <= limit
  } catch (error) {
    // Two first attempts at the same moment: the second one finds the counter now.
    if ((error as { code?: number }).code === 11000) return (await count()) <= limit
    throw error
  }
}

export async function clearAttempts(key: string): Promise<void> {
  await RateLimitModel.deleteOne({ key })
}
