import "server-only"

import type { QueryFilter } from "mongoose"

import { activityGroups, describeActivity, type ActivityGroup } from "@/lib/activity-text"
import { requireAdmin } from "@/lib/session"
import { CrmActivityModel, type CrmActivity } from "@/model/crm-activity-model"
import { UserModel } from "@/model/user-model"

const PAGE = 50

export type ActivityRow = {
  id: string
  userName: string
  text: string
  conversationId: string | null
  at: string
}

export type ActivityFilter = { user?: string; group?: ActivityGroup; before?: string }

export async function getActivity({ user, group, before }: ActivityFilter): Promise<{ rows: ActivityRow[]; next: string | null }> {
  await requireAdmin()
  const conditions: QueryFilter<CrmActivity> = {}
  if (user && /^[a-f\d]{24}$/i.test(user)) conditions.user = user
  if (group && Object.hasOwn(activityGroups, group)) conditions.type = { $in: [...activityGroups[group].types] }
  const cursor = before?.match(/^(\d{1,15})_([a-f\d]{24})$/i)
  if (cursor) {
    const at = new Date(Number(cursor[1]))
    conditions.$or = [{ at: { $lt: at } }, { at, _id: { $lt: cursor[2] } }]
  }

  const docs = await CrmActivityModel.find(conditions).sort({ at: -1, _id: -1 }).limit(PAGE + 1).lean()
  const page = docs.slice(0, PAGE)
  const last = page.at(-1)
  return {
    rows: page.map((doc) => ({
      id: String(doc._id),
      userName: doc.userName,
      text: describeActivity({
        type: doc.type,
        count: doc.count ?? null,
        detail: doc.detail ?? null,
        conversationName: doc.conversationName ?? null,
      }),
      conversationId: doc.conversation ? String(doc.conversation) : null,
      at: doc.at.toISOString(),
    })),
    next: docs.length > PAGE && last ? `${last.at.getTime()}_${last._id}` : null,
  }
}

export async function getActivityPeople(): Promise<{ id: string; name: string }[]> {
  await requireAdmin()
  const users = await UserModel.find().select("fullName").sort({ fullName: 1 }).lean()
  return users.map((user) => ({ id: String(user._id), name: user.fullName }))
}
