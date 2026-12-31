import "server-only"

import { inboxViews } from "@/config/crm"
import { resolveInboxes } from "@/lib/inbox-access"
import { UserModel } from "@/model/user-model"
import { WaConversationModel } from "@/model/wa-conversation-model"

/** Frees chats assigned to agents who can't open them, after inboxes changed. Otherwise nobody would answer them. */
export async function releaseHiddenChats(userId?: string): Promise<void> {
  const agents = await UserModel.find({ ...(userId ? { _id: userId } : {}), role: { $nin: ["admin", "super-admin"] }, inboxes: { $exists: true } })
    .select("inboxes")
    .lean<{ _id: unknown; inboxes?: string[] }[]>()
  await Promise.all(
    agents.map((agent) => {
      const visible = resolveInboxes("agent", agent.inboxes)
      const hidden = inboxViews.filter((view) => !visible.includes(view)).map((view) => (view === "unsorted" ? null : view))
      return WaConversationModel.updateMany(
        { "assignedTo.user": agent._id as string, category: { $in: hidden } },
        { $set: { assignedTo: null } }
      )
    })
  )
}
