import "server-only"

import type { Types } from "mongoose"

import { startOfToday } from "@/lib/format"
import { visibleChats } from "@/lib/inbox-access"
import { requireUser } from "@/lib/session"
import { CrmSessionModel } from "@/model/crm-session-model"
import { UserModel } from "@/model/user-model"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { WaMessageModel } from "@/model/wa-message-model"

type TeamToday = {
  id: string
  name: string
  read: number
  sent: number
  chats: number
  lastSeenAt: string | null
}

export type DashboardData = {
  unreadChats: number
  waitingChats: number
  receivedToday: number
  sentToday: number
  team: TeamToday[]
}

export async function getDashboard(): Promise<DashboardData> {
  const user = await requireUser()
  const today = startOfToday()
  const mine = visibleChats(user)
  // Messages don't know their inbox. Only chats with a message today can matter here, which keeps the list short.
  const inMyChats =
    "category" in mine
      ? { conversation: { $in: (await WaConversationModel.find({ ...mine, lastMessageAt: { $gte: today } }).select("_id").lean()).map((chat) => chat._id) } }
      : {}

  const [unreadChats, waitingChats, receivedToday, sentToday, reads, sends, users, seen] = await Promise.all([
    WaConversationModel.countDocuments({ ...mine, status: "open", unreadCount: { $gt: 0 } }),
    WaConversationModel.countDocuments({ ...mine, status: "open", "lastMessage.direction": "in" }),
    WaMessageModel.countDocuments({ ...inMyChats, sentAt: { $gte: today }, direction: "in" }),
    WaMessageModel.countDocuments({ ...inMyChats, sentAt: { $gte: today }, direction: "out", status: { $ne: "failed" } }),
    WaMessageModel.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { "readBy.at": { $gte: today } } },
      { $unwind: "$readBy" },
      { $match: { "readBy.at": { $gte: today } } },
      { $group: { _id: "$readBy.user", count: { $sum: 1 } } },
    ]),
    WaMessageModel.aggregate<{ _id: Types.ObjectId; count: number; chats: Types.ObjectId[] }>([
      { $match: { sentAt: { $gte: today }, direction: "out", status: { $ne: "failed" }, "sentBy.user": { $exists: true } } },
      { $group: { _id: "$sentBy.user", count: { $sum: 1 }, chats: { $addToSet: "$conversation" } } },
    ]),
    UserModel.find({ isActive: true }).select("fullName").sort({ fullName: 1 }).lean(),
    CrmSessionModel.aggregate<{ _id: Types.ObjectId; at: Date }>([{ $group: { _id: "$user", at: { $max: "$lastSeenAt" } } }]),
  ])

  const readBy = new Map(reads.map((item) => [String(item._id), item.count]))
  const sentBy = new Map(sends.map((item) => [String(item._id), item]))
  const seenBy = new Map(seen.map((item) => [String(item._id), item.at]))

  return {
    unreadChats,
    waitingChats,
    receivedToday,
    sentToday,
    team: users
      .map((user) => {
        const id = String(user._id)
        return {
          id,
          name: user.fullName,
          read: readBy.get(id) ?? 0,
          sent: sentBy.get(id)?.count ?? 0,
          chats: sentBy.get(id)?.chats.length ?? 0,
          lastSeenAt: seenBy.get(id)?.toISOString() ?? null,
        }
      })
      .sort((a, b) => b.sent - a.sent || b.read - a.read || a.name.localeCompare(b.name)),
  }
}
