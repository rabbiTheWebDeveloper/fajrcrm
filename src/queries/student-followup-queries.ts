import mongoose from "mongoose";
import { dbConnect } from "@/service/mongo";
import {
  StudentFollowUpModel,
  FOLLOWUP_CHANNELS,
  FOLLOWUP_CATEGORIES,
  FOLLOWUP_OUTCOMES,
  FOLLOWUP_STATUSES,
  type FollowUpChannel,
  type FollowUpCategory,
  type FollowUpOutcome,
  type FollowUpStatus,
} from "@/model/student-followup-model";
import { StudentModel } from "@/model/student-model";
import "@/model/user-model";

function isValidId(id: unknown): id is string {
  return typeof id === "string" && mongoose.isValidObjectId(id);
}

function normalizeEnum<T extends readonly string[]>(val: unknown, allowed: T, fallback: T[number]): T[number] {
  const s = String(val ?? "").trim().toLowerCase();
  return (allowed as readonly string[]).includes(s) ? (s as T[number]) : fallback;
}

export interface StudentFollowUpSummary {
  count: number;
  scheduledCount: number;
  overdueCount: number;
  dueTodayCount: number;
  lastFollowedUpAt: string | null;
  nextFollowUpDate: string | null;
}

export interface DueFollowUpCounts {
  dueCount: number;
  overdueCount: number;
  dueTodayCount: number;
  scheduledCount: number;
}

/** Bangladesh Time (UTC+6) start/end boundaries for today */
function bdTodayBounds() {
  const now = new Date();
  const BD_OFFSET_MS = 6 * 60 * 60 * 1000;
  const bdNow = new Date(now.getTime() + BD_OFFSET_MS);
  const startOfToday = new Date(
    Date.UTC(bdNow.getUTCFullYear(), bdNow.getUTCMonth(), bdNow.getUTCDate(), 0, 0, 0, 0) - BD_OFFSET_MS
  );
  const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);
  return { now, startOfToday, endOfToday };
}

export async function getStudentFollowUpSummary(studentId: string): Promise<StudentFollowUpSummary> {
  if (!isValidId(studentId)) {
    return { count: 0, scheduledCount: 0, overdueCount: 0, dueTodayCount: 0, lastFollowedUpAt: null, nextFollowUpDate: null };
  }
  await dbConnect();
  const sid = new mongoose.Types.ObjectId(studentId);
  const { now, startOfToday, endOfToday } = bdTodayBounds();

  const [agg] = await StudentFollowUpModel.aggregate([
    { $match: { student: sid } },
    {
      $group: {
        _id: "$student",
        count: { $sum: 1 },
        scheduledCount: {
          $sum: { $cond: [{ $in: ["$status", ["open", "scheduled"]] }, 1, 0] },
        },
        overdueCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ["$status", ["open", "scheduled"]] },
                  { $ne: ["$nextFollowUpDate", null] },
                  { $lt: ["$nextFollowUpDate", now] },
                ],
              },
              1,
              0,
            ],
          },
        },
        dueTodayCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ["$status", ["open", "scheduled"]] },
                  { $ne: ["$nextFollowUpDate", null] },
                  { $gte: ["$nextFollowUpDate", startOfToday] },
                  { $lt: ["$nextFollowUpDate", endOfToday] },
                ],
              },
              1,
              0,
            ],
          },
        },
        lastFollowedUpAt: { $max: "$followedUpAt" },
        nextFollowUpDate: {
          $min: {
            $cond: [
              {
                $and: [
                  { $in: ["$status", ["open", "scheduled"]] },
                  { $ne: ["$nextFollowUpDate", null] },
                ],
              },
              "$nextFollowUpDate",
              null,
            ],
          },
        },
      },
    },
  ]);

  if (!agg) {
    return { count: 0, scheduledCount: 0, overdueCount: 0, dueTodayCount: 0, lastFollowedUpAt: null, nextFollowUpDate: null };
  }

  return {
    count: agg.count || 0,
    scheduledCount: agg.scheduledCount || 0,
    overdueCount: agg.overdueCount || 0,
    dueTodayCount: agg.dueTodayCount || 0,
    lastFollowedUpAt: agg.lastFollowedUpAt ? new Date(agg.lastFollowedUpAt).toISOString() : null,
    nextFollowUpDate: agg.nextFollowUpDate ? new Date(agg.nextFollowUpDate).toISOString() : null,
  };
}

/**
 * Batch summary lookup for a page of students using a single $group aggregation (no N+1 queries).
 */
export async function getFollowUpSummariesForStudents(
  studentIds: (string | mongoose.Types.ObjectId)[]
): Promise<Record<string, StudentFollowUpSummary>> {
  const validIds = studentIds
    .map((id) => id?.toString())
    .filter((id): id is string => Boolean(id && mongoose.isValidObjectId(id)))
    .map((id) => new mongoose.Types.ObjectId(id));

  if (validIds.length === 0) return {};
  await dbConnect();
  const { now, startOfToday, endOfToday } = bdTodayBounds();

  const rows = await StudentFollowUpModel.aggregate([
    { $match: { student: { $in: validIds } } },
    {
      $group: {
        _id: "$student",
        count: { $sum: 1 },
        scheduledCount: {
          $sum: { $cond: [{ $in: ["$status", ["open", "scheduled"]] }, 1, 0] },
        },
        overdueCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ["$status", ["open", "scheduled"]] },
                  { $ne: ["$nextFollowUpDate", null] },
                  { $lt: ["$nextFollowUpDate", now] },
                ],
              },
              1,
              0,
            ],
          },
        },
        dueTodayCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ["$status", ["open", "scheduled"]] },
                  { $ne: ["$nextFollowUpDate", null] },
                  { $gte: ["$nextFollowUpDate", startOfToday] },
                  { $lt: ["$nextFollowUpDate", endOfToday] },
                ],
              },
              1,
              0,
            ],
          },
        },
        lastFollowedUpAt: { $max: "$followedUpAt" },
        nextFollowUpDate: {
          $min: {
            $cond: [
              {
                $and: [
                  { $in: ["$status", ["open", "scheduled"]] },
                  { $ne: ["$nextFollowUpDate", null] },
                ],
              },
              "$nextFollowUpDate",
              null,
            ],
          },
        },
      },
    },
  ]);

  const map: Record<string, StudentFollowUpSummary> = {};
  for (const row of rows) {
    if (!row?._id) continue;
    map[row._id.toString()] = {
      count: row.count || 0,
      scheduledCount: row.scheduledCount || 0,
      overdueCount: row.overdueCount || 0,
      dueTodayCount: row.dueTodayCount || 0,
      lastFollowedUpAt: row.lastFollowedUpAt ? new Date(row.lastFollowedUpAt).toISOString() : null,
      nextFollowUpDate: row.nextFollowUpDate ? new Date(row.nextFollowUpDate).toISOString() : null,
    };
  }
  return map;
}

/**
 * Counts distinct students in each due follow-up bucket for the Students CRM quick filter bar.
 */
export async function getDueFollowUpCounts(): Promise<DueFollowUpCounts> {
  await dbConnect();
  const { now, startOfToday, endOfToday } = bdTodayBounds();
  const [dueIds, overdueIds, dueTodayIds, scheduledIds] = await Promise.all([
    StudentFollowUpModel.distinct("student", {
      status: { $in: ["open", "scheduled"] },
      nextFollowUpDate: { $ne: null, $lt: endOfToday },
    }),
    StudentFollowUpModel.distinct("student", {
      status: { $in: ["open", "scheduled"] },
      nextFollowUpDate: { $ne: null, $lt: now },
    }),
    StudentFollowUpModel.distinct("student", {
      status: { $in: ["open", "scheduled"] },
      nextFollowUpDate: { $gte: startOfToday, $lt: endOfToday },
    }),
    StudentFollowUpModel.distinct("student", {
      status: { $in: ["open", "scheduled"] },
    }),
  ]);
  return {
    dueCount: dueIds.length,
    overdueCount: overdueIds.length,
    dueTodayCount: dueTodayIds.length,
    scheduledCount: scheduledIds.length,
  };
}

/**
 * Resolves a MongoDB student filter condition for the requested `followUpFilter`.
 */
export async function getFollowUpStudentCondition(
  followUpFilter: string,
  paidOrPendingStudentIds?: mongoose.Types.ObjectId[]
): Promise<Record<string, unknown> | null> {
  const key = String(followUpFilter || "").trim().toLowerCase();
  if (!key || key === "all") return null;

  await dbConnect();
  const { now, startOfToday, endOfToday } = bdTodayBounds();

  if (key === "due") {
    const ids = await StudentFollowUpModel.distinct("student", {
      status: { $in: ["open", "scheduled"] },
      nextFollowUpDate: { $ne: null, $lt: endOfToday },
    });
    return { _id: { $in: ids } };
  }
  if (key === "overdue") {
    const ids = await StudentFollowUpModel.distinct("student", {
      status: { $in: ["open", "scheduled"] },
      nextFollowUpDate: { $ne: null, $lt: now },
    });
    return { _id: { $in: ids } };
  }
  if (key === "due-today") {
    const ids = await StudentFollowUpModel.distinct("student", {
      status: { $in: ["open", "scheduled"] },
      nextFollowUpDate: { $gte: startOfToday, $lt: endOfToday },
    });
    return { _id: { $in: ids } };
  }
  if (key === "scheduled") {
    const ids = await StudentFollowUpModel.distinct("student", {
      status: { $in: ["open", "scheduled"] },
    });
    return { _id: { $in: ids } };
  }
  if (key === "has-followup") {
    const ids = await StudentFollowUpModel.distinct("student", {});
    return { _id: { $in: ids } };
  }
  if (key === "no-followup") {
    const ids = await StudentFollowUpModel.distinct("student", {});
    return { _id: { $nin: ids } };
  }
  if (key === "fee-due-unfollowed") {
    const followedIds = await StudentFollowUpModel.distinct("student", {});
    const excluded = [...(paidOrPendingStudentIds || []), ...followedIds];
    return { _id: { $nin: excluded } };
  }
  if (key === "fee-due-followed") {
    const followedIds = await StudentFollowUpModel.distinct("student", {});
    const paidSet = new Set((paidOrPendingStudentIds || []).map((id) => id.toString()));
    const unpaidFollowed = followedIds.filter((id) => !paidSet.has(id.toString()));
    return { _id: { $in: unpaidFollowed } };
  }
  return null;
}

export async function getStudentFollowUps(
  studentId: string,
  {
    limit = 100,
    category = "",
    channel = "",
    status = "",
  }: { limit?: number; category?: string; channel?: string; status?: string } = {}
) {
  if (!isValidId(studentId)) {
    throw new Error("Invalid student ID");
  }
  await dbConnect();
  const sid = new mongoose.Types.ObjectId(studentId);

  const query: Record<string, unknown> = { student: sid };
  if (category && category !== "all") query.category = category;
  if (channel && channel !== "all") query.channel = channel;
  if (status && status !== "all") query.status = status;

  const [followUps, summary] = await Promise.all([
    StudentFollowUpModel.find(query)
      .populate("createdBy", "fullName email avatar role designation")
      .populate("updatedBy", "fullName email avatar role designation")
      .sort({ followedUpAt: -1, createdAt: -1 })
      .limit(Math.max(1, Math.min(200, limit)))
      .lean(),
    getStudentFollowUpSummary(studentId),
  ]);

  return { followUps, summary };
}

export async function createStudentFollowUp({
  studentId,
  actorId,
  channel,
  category,
  outcome,
  status,
  summary,
  followedUpAt,
  nextFollowUpDate,
}: {
  studentId: string;
  actorId: string;
  channel?: FollowUpChannel | string;
  category?: FollowUpCategory | string;
  outcome?: FollowUpOutcome | string;
  status?: FollowUpStatus | string;
  summary: string;
  followedUpAt?: string | Date;
  nextFollowUpDate?: string | Date | null;
}) {
  if (!isValidId(studentId)) throw new Error("Invalid student ID");
  if (!isValidId(actorId)) throw new Error("Invalid user ID");
  const cleanSummary = String(summary || "").trim();
  if (!cleanSummary) throw new Error("Follow-up summary is required");

  await dbConnect();
  const exists = await StudentModel.exists({ _id: studentId });
  if (!exists) throw new Error("Student not found");

  const parsedNext =
    nextFollowUpDate && !isNaN(new Date(nextFollowUpDate).getTime()) ? new Date(nextFollowUpDate) : null;
  const parsedFollowedAt =
    followedUpAt && !isNaN(new Date(followedUpAt).getTime()) ? new Date(followedUpAt) : new Date();

  const resolvedStatus = status
    ? normalizeEnum(status, FOLLOWUP_STATUSES, parsedNext ? "scheduled" : "completed")
    : parsedNext
      ? "scheduled"
      : "completed";

  const created = await StudentFollowUpModel.create({
    student: new mongoose.Types.ObjectId(studentId),
    createdBy: new mongoose.Types.ObjectId(actorId),
    channel: normalizeEnum(channel, FOLLOWUP_CHANNELS, "whatsapp"),
    category: normalizeEnum(category, FOLLOWUP_CATEGORIES, "general"),
    outcome: normalizeEnum(outcome, FOLLOWUP_OUTCOMES, "connected"),
    status: resolvedStatus,
    summary: cleanSummary,
    followedUpAt: parsedFollowedAt,
    nextFollowUpDate: parsedNext,
  });

  const [populated, followUpSummary] = await Promise.all([
    StudentFollowUpModel.findById(created._id)
      .populate("createdBy", "fullName email avatar role designation")
      .populate("updatedBy", "fullName email avatar role designation")
      .lean(),
    getStudentFollowUpSummary(studentId),
  ]);

  return { followUp: populated, summary: followUpSummary };
}

export async function updateStudentFollowUp({
  studentId,
  followUpId,
  actorId,
  patch,
}: {
  studentId: string;
  followUpId: string;
  actorId: string;
  patch: {
    channel?: string;
    category?: string;
    outcome?: string;
    status?: string;
    summary?: string;
    followedUpAt?: string | Date;
    nextFollowUpDate?: string | Date | null;
  };
}) {
  if (!isValidId(studentId) || !isValidId(followUpId)) {
    throw new Error("Invalid student or follow-up ID");
  }
  await dbConnect();

  const updates: Record<string, unknown> = {
    updatedBy: isValidId(actorId) ? new mongoose.Types.ObjectId(actorId) : null,
  };

  if (patch.channel !== undefined) updates.channel = normalizeEnum(patch.channel, FOLLOWUP_CHANNELS, "whatsapp");
  if (patch.category !== undefined) updates.category = normalizeEnum(patch.category, FOLLOWUP_CATEGORIES, "general");
  if (patch.outcome !== undefined) updates.outcome = normalizeEnum(patch.outcome, FOLLOWUP_OUTCOMES, "connected");
  if (patch.status !== undefined) updates.status = normalizeEnum(patch.status, FOLLOWUP_STATUSES, "completed");
  if (patch.summary !== undefined) {
    const clean = String(patch.summary).trim();
    if (!clean) throw new Error("Summary cannot be empty");
    updates.summary = clean;
  }
  if (patch.followedUpAt !== undefined) {
    const d = new Date(patch.followedUpAt);
    if (!isNaN(d.getTime())) updates.followedUpAt = d;
  }
  if (patch.nextFollowUpDate !== undefined) {
    if (!patch.nextFollowUpDate) {
      updates.nextFollowUpDate = null;
    } else {
      const d = new Date(patch.nextFollowUpDate);
      if (!isNaN(d.getTime())) updates.nextFollowUpDate = d;
    }
  }

  const updated = await StudentFollowUpModel.findOneAndUpdate(
    { _id: followUpId, student: studentId },
    { $set: updates },
    { returnDocument: "after" }
  )
    .populate("createdBy", "fullName email avatar role designation")
    .populate("updatedBy", "fullName email avatar role designation")
    .lean();

  if (!updated) throw new Error("Follow-up entry not found");

  const summary = await getStudentFollowUpSummary(studentId);
  return { followUp: updated, summary };
}

export async function deleteStudentFollowUp({
  studentId,
  followUpId,
}: {
  studentId: string;
  followUpId: string;
}) {
  if (!isValidId(studentId) || !isValidId(followUpId)) {
    throw new Error("Invalid student or follow-up ID");
  }
  await dbConnect();

  const deleted = await StudentFollowUpModel.findOneAndDelete({
    _id: followUpId,
    student: studentId,
  }).lean();

  if (!deleted) throw new Error("Follow-up entry not found");

  const summary = await getStudentFollowUpSummary(studentId);
  return { deletedId: followUpId, summary };
}
