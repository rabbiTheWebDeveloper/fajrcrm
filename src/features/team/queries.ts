import "server-only"

import type { Types } from "mongoose"

import { resolveInboxes } from "@/lib/inbox-access"
import { requireSuperAdmin, toUserRole } from "@/lib/session"
import { CrmSessionModel } from "@/model/crm-session-model"
import { UserModel } from "@/model/user-model"

import type { TeamMember } from "./types"

export async function getTeam(): Promise<TeamMember[]> {
  await requireSuperAdmin()
  const [users, seen] = await Promise.all([
    UserModel.find().select("fullName email phone role inboxes isActive lastLogin").sort({ isActive: -1, fullName: 1 }).lean(),
    CrmSessionModel.aggregate<{ _id: Types.ObjectId; at: Date }>([
      { $group: { _id: "$user", at: { $max: "$lastSeenAt" } } },
    ]),
  ])
  const seenBy = new Map(seen.map((item) => [String(item._id), item.at]))
  return users.map((user) => ({
    id: String(user._id),
    name: user.fullName,
    email: user.email,
    phone: user.phone ?? "",
    role: toUserRole(user.role),
    inboxes: resolveInboxes(toUserRole(user.role), user.inboxes),
    active: user.isActive ?? false,
    lastLoginAt: user.lastLogin?.toISOString() ?? null,
    lastSeenAt: seenBy.get(String(user._id))?.toISOString() ?? null,
  }))
}
