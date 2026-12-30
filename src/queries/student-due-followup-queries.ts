import mongoose from "mongoose";
import { dbConnect } from "@/service/mongo";
import {
  StudentDueFollowUpModel,
  DUE_FOLLOWUP_CHANNELS,
  DUE_FOLLOWUP_OUTCOMES,
  DUE_FOLLOWUP_STATUSES,
  type DueFollowUpChannel,
  type DueFollowUpOutcome,
  type DueFollowUpStatus,
} from "@/model/student-due-followup-model";
import { StudentModel } from "@/model/student-model";
import "@/model/user-model";

function isValidId(id: unknown): id is string {
  return typeof id === "string" && mongoose.isValidObjectId(id);
}

function normalizeEnum<T extends readonly string[]>(val: unknown, allowed: T, fallback: T[number]): T[number] {
  const s = String(val ?? "").trim().toLowerCase();
  return (allowed as readonly string[]).includes(s) ? (s as T[number]) : fallback;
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

export interface StudentDueFollowUpSummary {
  count: number;
  pendingCount: number;
  overdueCount: number;
  dueTodayCount: number;
  lastFollowedUpAt: string | null;
  nextFollowUpDate: string | null;
  promisedPayDate: string | null;
  latestDueAmount: number;
}

export interface GlobalDueFollowUpCounts {
  dueCount: number;
  overdueCount: number;
  dueTodayCount: number;
  pendingCount: number;
}

const EMPTY_SUMMARY: StudentDueFollowUpSummary = {
  count: 0,
  pendingCount: 0,
  overdueCount: 0,
  dueTodayCount: 0,
  lastFollowedUpAt: null,
  nextFollowUpDate: null,
  promisedPayDate: null,
  latestDueAmount: 0,
};

export async function getStudentDueFollowUpSummary(studentId: string): Promise<StudentDueFollowUpSummary> {
  if (!isValidId(studentId)) return { ...EMPTY_SUMMARY };
  await dbConnect();
  const sid = new mongoose.Types.ObjectId(studentId);
  const { now, startOfToday, endOfToday } = bdTodayBounds();

  const [agg] = await StudentDueFollowUpModel.aggregate([
    { $match: { student: sid } },
    { $sort: { followedUpAt: -1, createdAt: -1 } },
    {
      $group: {
        _id: "$student",
        count: { $sum: 1 },
        pendingCount: {
          $sum: { $cond: [{ $in: ["$status", ["pending", "promised"]] }, 1, 0] },
        },
        overdueCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ["$status", ["pending", "promised"]] },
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
                  { $in: ["$status", ["pending", "promised"]] },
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
                  { $in: ["$status", ["pending", "promised"]] },
                  { $ne: ["$nextFollowUpDate", null] },
                ],
              },
              "$nextFollowUpDate",
              null,
            ],
          },
        },
        promisedPayDate: {
          $min: {
            $cond: [
              {
                $and: [
                  { $in: ["$status", ["pending", "promised"]] },
                  { $ne: ["$promisedPayDate", null] },
                ],
              },
              "$promisedPayDate",
              null,
            ],
          },
        },
        latestDueAmount: { $first: "$dueAmount" },
      },
    },
  ]);

  if (!agg) return { ...EMPTY_SUMMARY };

  return {
    count: agg.count || 0,
    pendingCount: agg.pendingCount || 0,
    overdueCount: agg.overdueCount || 0,
    dueTodayCount: agg.dueTodayCount || 0,
    lastFollowedUpAt: agg.lastFollowedUpAt ? new Date(agg.lastFollowedUpAt).toISOString() : null,
    nextFollowUpDate: agg.nextFollowUpDate ? new Date(agg.nextFollowUpDate).toISOString() : null,
    promisedPayDate: agg.promisedPayDate ? new Date(agg.promisedPayDate).toISOString() : null,
    latestDueAmount: Number(agg.latestDueAmount) || 0,
  };
}

/**
 * Single $group batch aggregation across `StudentDueFollowUpModel` for a page of students (no N+1 queries).
 */
export async function getDueFollowUpSummariesForStudents(
  studentIds: (string | mongoose.Types.ObjectId)[]
): Promise<Record<string, StudentDueFollowUpSummary>> {
  const validIds = studentIds
    .map((id) => id?.toString())
    .filter((id): id is string => Boolean(id && mongoose.isValidObjectId(id)))
    .map((id) => new mongoose.Types.ObjectId(id));

  if (validIds.length === 0) return {};
  await dbConnect();
  const { now, startOfToday, endOfToday } = bdTodayBounds();

  const rows = await StudentDueFollowUpModel.aggregate([
    { $match: { student: { $in: validIds } } },
    { $sort: { followedUpAt: -1, createdAt: -1 } },
    {
      $group: {
        _id: "$student",
        count: { $sum: 1 },
        pendingCount: {
          $sum: { $cond: [{ $in: ["$status", ["pending", "promised"]] }, 1, 0] },
        },
        overdueCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ["$status", ["pending", "promised"]] },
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
                  { $in: ["$status", ["pending", "promised"]] },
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
                  { $in: ["$status", ["pending", "promised"]] },
                  { $ne: ["$nextFollowUpDate", null] },
                ],
              },
              "$nextFollowUpDate",
              null,
            ],
          },
        },
        promisedPayDate: {
          $min: {
            $cond: [
              {
                $and: [
                  { $in: ["$status", ["pending", "promised"]] },
                  { $ne: ["$promisedPayDate", null] },
                ],
              },
              "$promisedPayDate",
              null,
            ],
          },
        },
        latestDueAmount: { $first: "$dueAmount" },
      },
    },
  ]);

  const map: Record<string, StudentDueFollowUpSummary> = {};
  for (const row of rows) {
    if (!row?._id) continue;
    map[row._id.toString()] = {
      count: row.count || 0,
      pendingCount: row.pendingCount || 0,
      overdueCount: row.overdueCount || 0,
      dueTodayCount: row.dueTodayCount || 0,
      lastFollowedUpAt: row.lastFollowedUpAt ? new Date(row.lastFollowedUpAt).toISOString() : null,
      nextFollowUpDate: row.nextFollowUpDate ? new Date(row.nextFollowUpDate).toISOString() : null,
      promisedPayDate: row.promisedPayDate ? new Date(row.promisedPayDate).toISOString() : null,
      latestDueAmount: Number(row.latestDueAmount) || 0,
    };
  }
  return map;
}

/**
 * Counts distinct students in each Due Follow-Up bucket from the dedicated `StudentDueFollowUp` collection.
 */
export async function getGlobalDueFollowUpCounts(): Promise<GlobalDueFollowUpCounts> {
  await dbConnect();
  const { now, startOfToday, endOfToday } = bdTodayBounds();
  const [dueIds, overdueIds, dueTodayIds, pendingIds] = await Promise.all([
    StudentDueFollowUpModel.distinct("student", {
      status: { $in: ["pending", "promised"] },
      nextFollowUpDate: { $ne: null, $lt: endOfToday },
    }),
    StudentDueFollowUpModel.distinct("student", {
      status: { $in: ["pending", "promised"] },
      nextFollowUpDate: { $ne: null, $lt: now },
    }),
    StudentDueFollowUpModel.distinct("student", {
      status: { $in: ["pending", "promised"] },
      nextFollowUpDate: { $gte: startOfToday, $lt: endOfToday },
    }),
    StudentDueFollowUpModel.distinct("student", {
      status: { $in: ["pending", "promised"] },
    }),
  ]);
  return {
    dueCount: dueIds.length,
    overdueCount: overdueIds.length,
    dueTodayCount: dueTodayIds.length,
    pendingCount: pendingIds.length,
  };
}

/**
 * Resolves a MongoDB student filter condition for `dueFollowUpFilter` against `StudentDueFollowUpModel`.
 */
export async function getDueFollowUpStudentCondition(
  dueFollowUpFilter: string,
  paidOrPendingStudentIds?: mongoose.Types.ObjectId[]
): Promise<Record<string, unknown> | null> {
  const key = String(dueFollowUpFilter || "").trim().toLowerCase();
  if (!key || key === "all") return null;

  await dbConnect();
  const { now, startOfToday, endOfToday } = bdTodayBounds();

  if (key === "due") {
    const ids = await StudentDueFollowUpModel.distinct("student", {
      status: { $in: ["pending", "promised"] },
      nextFollowUpDate: { $ne: null, $lt: endOfToday },
    });
    return { _id: { $in: ids } };
  }
  if (key === "overdue") {
    const ids = await StudentDueFollowUpModel.distinct("student", {
      status: { $in: ["pending", "promised"] },
      nextFollowUpDate: { $ne: null, $lt: now },
    });
    return { _id: { $in: ids } };
  }
  if (key === "due-today") {
    const ids = await StudentDueFollowUpModel.distinct("student", {
      status: { $in: ["pending", "promised"] },
      nextFollowUpDate: { $gte: startOfToday, $lt: endOfToday },
    });
    return { _id: { $in: ids } };
  }
  if (key === "pending") {
    const ids = await StudentDueFollowUpModel.distinct("student", {
      status: { $in: ["pending", "promised"] },
    });
    return { _id: { $in: ids } };
  }
  if (key === "resolved") {
    const ids = await StudentDueFollowUpModel.distinct("student", {
      status: "resolved",
    });
    return { _id: { $in: ids } };
  }
  if (key === "fee-due-unfollowed") {
    const followedIds = await StudentDueFollowUpModel.distinct("student", {});
    const excluded = [...(paidOrPendingStudentIds || []), ...followedIds];
    return { _id: { $nin: excluded } };
  }
  if (key === "fee-due-followed") {
    const followedIds = await StudentDueFollowUpModel.distinct("student", {});
    const paidSet = new Set((paidOrPendingStudentIds || []).map((id) => id.toString()));
    const unpaidFollowed = followedIds.filter((id) => !paidSet.has(id.toString()));
    return { _id: { $in: unpaidFollowed } };
  }
  return null;
}

export async function getStudentDueFollowUps(
  studentId: string,
  {
    limit = 100,
    billingMonth = "",
    status = "",
  }: { limit?: number; billingMonth?: string; status?: string } = {}
) {
  if (!isValidId(studentId)) throw new Error("Invalid student ID");
  await dbConnect();
  const sid = new mongoose.Types.ObjectId(studentId);

  const query: Record<string, unknown> = { student: sid };
  if (billingMonth && billingMonth !== "all") query.billingMonth = billingMonth;
  if (status && status !== "all") query.status = status;

  const [dueFollowUps, summary] = await Promise.all([
    StudentDueFollowUpModel.find(query)
      .populate("createdBy", "fullName email avatar role designation")
      .populate("updatedBy", "fullName email avatar role designation")
      .sort({ followedUpAt: -1, createdAt: -1 })
      .limit(Math.max(1, Math.min(200, limit)))
      .lean(),
    getStudentDueFollowUpSummary(studentId),
  ]);

  return { dueFollowUps, summary };
}

export async function createStudentDueFollowUp({
  studentId,
  actorId,
  billingMonth,
  dueAmount,
  promisedAmount,
  channel,
  outcome,
  status,
  note,
  followedUpAt,
  promisedPayDate,
  nextFollowUpDate,
}: {
  studentId: string;
  actorId: string;
  billingMonth?: string;
  dueAmount?: number;
  promisedAmount?: number;
  channel?: DueFollowUpChannel | string;
  outcome?: DueFollowUpOutcome | string;
  status?: DueFollowUpStatus | string;
  note: string;
  followedUpAt?: string | Date;
  promisedPayDate?: string | Date | null;
  nextFollowUpDate?: string | Date | null;
}) {
  if (!isValidId(studentId)) throw new Error("Invalid student ID");
  if (!isValidId(actorId)) throw new Error("Invalid user ID");
  const cleanNote = String(note || "").trim();
  if (!cleanNote) throw new Error("Due follow-up note is required");

  await dbConnect();
  const exists = await StudentModel.exists({ _id: studentId });
  if (!exists) throw new Error("Student not found");

  const defaultMonth = new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const cleanMonth = String(billingMonth || defaultMonth).trim() || defaultMonth;
  const parsedPromised =
    promisedPayDate && !isNaN(new Date(promisedPayDate).getTime()) ? new Date(promisedPayDate) : null;
  const parsedNext =
    nextFollowUpDate && !isNaN(new Date(nextFollowUpDate).getTime()) ? new Date(nextFollowUpDate) : null;
  const parsedFollowedAt =
    followedUpAt && !isNaN(new Date(followedUpAt).getTime()) ? new Date(followedUpAt) : new Date();

  const resolvedOutcome = normalizeEnum(outcome, DUE_FOLLOWUP_OUTCOMES, "promised-to-pay");
  const inferredStatus: DueFollowUpStatus =
    resolvedOutcome === "paid" ? "resolved" : parsedPromised || resolvedOutcome === "promised-to-pay" ? "promised" : "pending";
  const resolvedStatus = status ? normalizeEnum(status, DUE_FOLLOWUP_STATUSES, inferredStatus) : inferredStatus;

  const created = await StudentDueFollowUpModel.create({
    student: new mongoose.Types.ObjectId(studentId),
    createdBy: new mongoose.Types.ObjectId(actorId),
    billingMonth: cleanMonth,
    dueAmount: Math.max(0, Number(dueAmount) || 0),
    promisedAmount: Math.max(0, Number(promisedAmount) || 0),
    channel: normalizeEnum(channel, DUE_FOLLOWUP_CHANNELS, "whatsapp"),
    outcome: resolvedOutcome,
    status: resolvedStatus,
    note: cleanNote,
    followedUpAt: parsedFollowedAt,
    promisedPayDate: parsedPromised,
    nextFollowUpDate: parsedNext,
    resolvedAt: resolvedStatus === "resolved" ? new Date() : null,
  });

  const [populated, summary] = await Promise.all([
    StudentDueFollowUpModel.findById(created._id)
      .populate("createdBy", "fullName email avatar role designation")
      .populate("updatedBy", "fullName email avatar role designation")
      .lean(),
    getStudentDueFollowUpSummary(studentId),
  ]);

  return { dueFollowUp: populated, summary };
}

export async function updateStudentDueFollowUp({
  studentId,
  dueFollowUpId,
  actorId,
  patch,
}: {
  studentId: string;
  dueFollowUpId: string;
  actorId: string;
  patch: {
    billingMonth?: string;
    dueAmount?: number;
    promisedAmount?: number;
    channel?: string;
    outcome?: string;
    status?: string;
    note?: string;
    promisedPayDate?: string | Date | null;
    nextFollowUpDate?: string | Date | null;
  };
}) {
  if (!isValidId(studentId) || !isValidId(dueFollowUpId)) {
    throw new Error("Invalid student or due follow-up ID");
  }
  await dbConnect();

  const updates: Record<string, unknown> = {
    updatedBy: isValidId(actorId) ? new mongoose.Types.ObjectId(actorId) : null,
  };

  if (patch.billingMonth !== undefined) updates.billingMonth = String(patch.billingMonth).trim();
  if (patch.dueAmount !== undefined) updates.dueAmount = Math.max(0, Number(patch.dueAmount) || 0);
  if (patch.promisedAmount !== undefined) updates.promisedAmount = Math.max(0, Number(patch.promisedAmount) || 0);
  if (patch.channel !== undefined) updates.channel = normalizeEnum(patch.channel, DUE_FOLLOWUP_CHANNELS, "whatsapp");
  if (patch.outcome !== undefined) updates.outcome = normalizeEnum(patch.outcome, DUE_FOLLOWUP_OUTCOMES, "promised-to-pay");
  if (patch.status !== undefined) {
    const nextStatus = normalizeEnum(patch.status, DUE_FOLLOWUP_STATUSES, "pending");
    updates.status = nextStatus;
    updates.resolvedAt = nextStatus === "resolved" ? new Date() : null;
  }
  if (patch.note !== undefined) {
    const clean = String(patch.note).trim();
    if (!clean) throw new Error("Note cannot be empty");
    updates.note = clean;
  }
  if (patch.promisedPayDate !== undefined) {
    updates.promisedPayDate =
      patch.promisedPayDate && !isNaN(new Date(patch.promisedPayDate).getTime()) ? new Date(patch.promisedPayDate) : null;
  }
  if (patch.nextFollowUpDate !== undefined) {
    updates.nextFollowUpDate =
      patch.nextFollowUpDate && !isNaN(new Date(patch.nextFollowUpDate).getTime()) ? new Date(patch.nextFollowUpDate) : null;
  }

  const updated = await StudentDueFollowUpModel.findOneAndUpdate(
    { _id: dueFollowUpId, student: studentId },
    { $set: updates },
    { returnDocument: "after" }
  )
    .populate("createdBy", "fullName email avatar role designation")
    .populate("updatedBy", "fullName email avatar role designation")
    .lean();

  if (!updated) throw new Error("Due follow-up entry not found");

  const summary = await getStudentDueFollowUpSummary(studentId);
  return { dueFollowUp: updated, summary };
}

export async function deleteStudentDueFollowUp({
  studentId,
  dueFollowUpId,
}: {
  studentId: string;
  dueFollowUpId: string;
}) {
  if (!isValidId(studentId) || !isValidId(dueFollowUpId)) {
    throw new Error("Invalid student or due follow-up ID");
  }
  await dbConnect();

  const deleted = await StudentDueFollowUpModel.findOneAndDelete({
    _id: dueFollowUpId,
    student: studentId,
  }).lean();

  if (!deleted) throw new Error("Due follow-up entry not found");

  const summary = await getStudentDueFollowUpSummary(studentId);
  return { deletedId: dueFollowUpId, summary };
}
