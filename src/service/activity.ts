import "server-only"

import type { CurrentUser } from "@/lib/session"
import { CrmActivityModel, type ActivityType } from "@/model/crm-activity-model"
import { dbConnect } from "@/service/mongo"

type Entry = {
  type: ActivityType
  user: Pick<CurrentUser, "id" | "name">
  conversation?: { id: string; name: string }
  count?: number
  detail?: string
}

/** Adds to the record of who did what. Never stores message text. */
export async function logActivity({ type, user, conversation, count, detail }: Entry): Promise<void> {
  await dbConnect()
  await CrmActivityModel.create({
    type,
    user: user.id,
    userName: user.name,
    conversation: conversation?.id ?? null,
    conversationName: conversation?.name ?? null,
    count: count ?? null,
    detail: detail ?? null,
    at: new Date(),
  })
}

const SAME_VISIT_MS = 10 * 60_000

/** Reading on in the same chat extends the last entry instead of adding one for every few messages. */
export async function logRead(user: Entry["user"], conversation: { id: string; name: string }, count: number): Promise<void> {
  await dbConnect()
  const latest = await CrmActivityModel.findOne({ user: user.id }).sort({ at: -1, _id: -1 }).lean()
  const sameVisit =
    latest?.type === "messages.read" &&
    String(latest.conversation) === conversation.id &&
    Date.now() - latest.at.getTime() < SAME_VISIT_MS

  if (sameVisit) {
    await CrmActivityModel.updateOne({ _id: latest._id }, { $inc: { count }, $set: { at: new Date() } })
  } else {
    await logActivity({ type: "messages.read", user, conversation, count })
  }
}
