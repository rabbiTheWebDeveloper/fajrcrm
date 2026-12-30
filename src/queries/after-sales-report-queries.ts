import mongoose from "mongoose";
import { dbConnect } from "@/service/mongo";
import {
  StudentDueFollowUpModel,
  DUE_FOLLOWUP_CHANNELS,
  DUE_FOLLOWUP_OUTCOMES,
  DUE_FOLLOWUP_STATUSES,
} from "@/model/student-due-followup-model";
import {
  StudentFollowUpModel,
  FOLLOWUP_CHANNELS,
  FOLLOWUP_CATEGORIES,
  FOLLOWUP_OUTCOMES,
  FOLLOWUP_STATUSES,
} from "@/model/student-followup-model";
import { UserModel } from "@/model/user-model";
import "@/model/student-model";

const BD_OFFSET_MS = 6 * 60 * 60 * 1000;

function bdTodayBounds() {
  const now = new Date();
  const bdNow = new Date(now.getTime() + BD_OFFSET_MS);
  const startOfToday = new Date(
    Date.UTC(bdNow.getUTCFullYear(), bdNow.getUTCMonth(), bdNow.getUTCDate(), 0, 0, 0, 0) - BD_OFFSET_MS
  );
  const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);
  return { now, startOfToday, endOfToday };
}

function parseDateBoundary(dateStr: string | undefined, endOfDay: boolean): Date | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  // Support YYYY-MM-DD in Bangladesh Time (UTC+6)
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]) - 1;
    const day = Number(ymd[3]);
    const utcMs = Date.UTC(year, month, day, 0, 0, 0, 0) - BD_OFFSET_MS;
    return new Date(endOfDay ? utcMs + 24 * 60 * 60 * 1000 - 1 : utcMs);
  }
  const parsed = new Date(trimmed);
  if (isNaN(parsed.getTime())) return null;
  return parsed;
}

function normalizeRoleKey(role?: string): string {
  return String(role || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");
}

function isAfterSalesRole(role?: string): boolean {
  const compact = String(role || "")
    .toLowerCase()
    .replace(/[-_\s]/g, "");
  return compact === "aftersales" || compact.includes("aftersale");
}

function isSalesOrCrmRole(role?: string): boolean {
  const compact = String(role || "")
    .toLowerCase()
    .replace(/[-_\s]/g, "");
  return (
    ["newsales", "aftersales", "sales", "crm", "customerexecutive", "cam", "bd", "headofsales"].includes(compact) ||
    compact.includes("sales") ||
    compact.includes("crm")
  );
}

function buildRecentMonthChoices(existing: string[]): string[] {
  const set = new Set<string>();
  const now = new Date();
  for (let i = 0; i < 6; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    set.add(d.toLocaleDateString("en-US", { month: "long", year: "numeric" }));
  }
  for (const m of existing) {
    if (m && typeof m === "string" && m.trim()) set.add(m.trim());
  }
  return Array.from(set).sort((a, b) => {
    const da = new Date(`1 ${a}`).getTime();
    const db = new Date(`1 ${b}`).getTime();
    if (!isNaN(da) && !isNaN(db)) return db - da;
    return b.localeCompare(a);
  });
}

export interface AfterSalesReportFilters {
  fromDate?: string;
  toDate?: string;
  billingMonth?: string;
  userId?: string;
  role?: string;
  dueStatus?: string;
  followUpStatus?: string;
  channel?: string;
  category?: string;
  search?: string;
  includeZeroActivity?: boolean;
  logsLimit?: number;
}

export interface UserFollowUpReportRow {
  userId: string;
  fullName: string;
  email: string;
  role: string;
  designation: string;
  department: string;
  avatar: string;
  // Due follow-ups
  dueCount: number;
  dueUniqueStudents: number;
  duePending: number;
  duePromised: number;
  dueResolved: number;
  dueOverdue: number;
  dueToday: number;
  dueTotalAmount: number;
  duePromisedAmount: number;
  dueResolutionRate: number;
  dueLastAt: string | null;
  // General student follow-ups
  followUpCount: number;
  followUpUniqueStudents: number;
  followUpOpen: number;
  followUpScheduled: number;
  followUpCompleted: number;
  followUpOverdue: number;
  followUpDueToday: number;
  followUpCompletionRate: number;
  followUpLastAt: string | null;
  // Combined
  totalFollowUps: number;
  combinedUniqueStudents: number;
  lastActivityAt: string | null;
}

export async function getAfterSalesFollowUpReport(filters: AfterSalesReportFilters = {}) {
  await dbConnect();
  const { now, startOfToday, endOfToday } = bdTodayBounds();

  const fromDateObj = parseDateBoundary(filters.fromDate, false);
  const toDateObj = parseDateBoundary(filters.toDate, true);
  const billingMonth = String(filters.billingMonth || "").trim();
  const userIdFilter = String(filters.userId || "").trim();
  const roleFilter = String(filters.role || "all").trim().toLowerCase();
  const dueStatusFilter = String(filters.dueStatus || "all").trim().toLowerCase();
  const followUpStatusFilter = String(filters.followUpStatus || "all").trim().toLowerCase();
  const channelFilter = String(filters.channel || "all").trim().toLowerCase();
  const categoryFilter = String(filters.category || "all").trim().toLowerCase();
  const search = String(filters.search || "").trim().toLowerCase();
  const includeZeroActivity = Boolean(filters.includeZeroActivity);
  const logsLimit = Math.max(20, Math.min(500, Number(filters.logsLimit) || 150));

  // Fetch all non-student, non-teacher office users for enrichment + role filtering
  const allOfficeUsers = await UserModel.find({
    role: { $nin: ["student", "teacher"] },
  })
    .select("_id fullName email role designation department avatar isActive")
    .sort({ fullName: 1 })
    .lean();

  const userMap = new Map<
    string,
    {
      _id: string;
      fullName: string;
      email: string;
      role: string;
      designation: string;
      department: string;
      avatar: string;
      isActive: boolean;
    }
  >();

  const distinctRoles = new Set<string>();
  for (const u of allOfficeUsers) {
    const uid = u._id.toString();
    const roleVal = String(u.role || "staff");
    distinctRoles.add(roleVal);
    userMap.set(uid, {
      _id: uid,
      fullName: u.fullName || "Staff User",
      email: u.email || "",
      role: roleVal,
      designation: u.designation || "",
      department: u.department || "",
      avatar: u.avatar || "",
      isActive: u.isActive !== false,
    });
  }

  // Determine allowed user ObjectIds if role or userId filter is applied
  let allowedUserIds: mongoose.Types.ObjectId[] | null = null;
  if (userIdFilter && userIdFilter !== "all" && mongoose.isValidObjectId(userIdFilter)) {
    allowedUserIds = [new mongoose.Types.ObjectId(userIdFilter)];
  } else if (roleFilter && roleFilter !== "all") {
    const matchedIds: mongoose.Types.ObjectId[] = [];
    for (const u of userMap.values()) {
      const normalized = normalizeRoleKey(u.role);
      if (roleFilter === "after-sales-team") {
        if (isAfterSalesRole(u.role)) matchedIds.push(new mongoose.Types.ObjectId(u._id));
      } else if (roleFilter === "sales-crm") {
        if (isSalesOrCrmRole(u.role)) matchedIds.push(new mongoose.Types.ObjectId(u._id));
      } else if (normalized === normalizeRoleKey(roleFilter)) {
        matchedIds.push(new mongoose.Types.ObjectId(u._id));
      }
    }
    allowedUserIds = matchedIds;
  }

  // Build match query for StudentDueFollowUp
  const dueMatch: Record<string, unknown> = {};
  if (fromDateObj || toDateObj) {
    const range: Record<string, Date> = {};
    if (fromDateObj) range.$gte = fromDateObj;
    if (toDateObj) range.$lte = toDateObj;
    dueMatch.followedUpAt = range;
  }
  if (billingMonth && billingMonth !== "all") {
    dueMatch.billingMonth = billingMonth;
  }
  if (allowedUserIds !== null) {
    dueMatch.createdBy = { $in: allowedUserIds };
  }
  if (channelFilter && channelFilter !== "all") {
    if ((DUE_FOLLOWUP_CHANNELS as readonly string[]).includes(channelFilter)) {
      dueMatch.channel = channelFilter;
    } else {
      // e.g. "zoom" is not in due channels -> force empty match
      dueMatch.channel = "__none__";
    }
  }
  if (dueStatusFilter && dueStatusFilter !== "all") {
    if ((DUE_FOLLOWUP_STATUSES as readonly string[]).includes(dueStatusFilter)) {
      dueMatch.status = dueStatusFilter;
    } else if (dueStatusFilter === "overdue") {
      dueMatch.status = { $in: ["pending", "promised"] };
      dueMatch.nextFollowUpDate = { $ne: null, $lt: now };
    } else if (dueStatusFilter === "due-today") {
      dueMatch.status = { $in: ["pending", "promised"] };
      dueMatch.nextFollowUpDate = { $gte: startOfToday, $lt: endOfToday };
    }
  }

  // Build match query for StudentFollowUp
  const followUpMatch: Record<string, unknown> = {};
  if (fromDateObj || toDateObj) {
    const range: Record<string, Date> = {};
    if (fromDateObj) range.$gte = fromDateObj;
    if (toDateObj) range.$lte = toDateObj;
    followUpMatch.followedUpAt = range;
  }
  if (allowedUserIds !== null) {
    followUpMatch.createdBy = { $in: allowedUserIds };
  }
  if (channelFilter && channelFilter !== "all") {
    if ((FOLLOWUP_CHANNELS as readonly string[]).includes(channelFilter)) {
      followUpMatch.channel = channelFilter;
    } else {
      followUpMatch.channel = "__none__";
    }
  }
  if (categoryFilter && categoryFilter !== "all" && (FOLLOWUP_CATEGORIES as readonly string[]).includes(categoryFilter)) {
    followUpMatch.category = categoryFilter;
  }
  if (followUpStatusFilter && followUpStatusFilter !== "all") {
    if ((FOLLOWUP_STATUSES as readonly string[]).includes(followUpStatusFilter)) {
      followUpMatch.status = followUpStatusFilter;
    } else if (followUpStatusFilter === "overdue") {
      followUpMatch.status = { $in: ["open", "scheduled"] };
      followUpMatch.nextFollowUpDate = { $ne: null, $lt: now };
    } else if (followUpStatusFilter === "due-today") {
      followUpMatch.status = { $in: ["open", "scheduled"] };
      followUpMatch.nextFollowUpDate = { $gte: startOfToday, $lt: endOfToday };
    }
  }

  // Run all aggregations and log fetches in parallel
  const [
    dueByUserAgg,
    followUpByUserAgg,
    dueSummaryAgg,
    followUpSummaryAgg,
    dueOutcomeAgg,
    dueStatusAgg,
    dueChannelAgg,
    followUpCategoryAgg,
    followUpChannelAgg,
    followUpOutcomeAgg,
    dueDailyAgg,
    followUpDailyAgg,
    distinctBillingMonths,
    dueLogsRaw,
    dueLogsTotal,
    followUpLogsRaw,
    followUpLogsTotal,
  ] = await Promise.all([
    // 1. User-wise Due Follow-Ups
    StudentDueFollowUpModel.aggregate([
      { $match: dueMatch },
      {
        $group: {
          _id: "$createdBy",
          count: { $sum: 1 },
          students: { $addToSet: "$student" },
          pending: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } },
          promised: { $sum: { $cond: [{ $eq: ["$status", "promised"] }, 1, 0] } },
          resolved: { $sum: { $cond: [{ $eq: ["$status", "resolved"] }, 1, 0] } },
          overdue: {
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
          dueToday: {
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
          totalDueAmount: { $sum: { $ifNull: ["$dueAmount", 0] } },
          totalPromisedAmount: { $sum: { $ifNull: ["$promisedAmount", 0] } },
          lastAt: { $max: "$followedUpAt" },
        },
      },
    ]),

    // 2. User-wise Student Follow-Ups
    StudentFollowUpModel.aggregate([
      { $match: followUpMatch },
      {
        $group: {
          _id: "$createdBy",
          count: { $sum: 1 },
          students: { $addToSet: "$student" },
          open: { $sum: { $cond: [{ $eq: ["$status", "open"] }, 1, 0] } },
          scheduled: { $sum: { $cond: [{ $eq: ["$status", "scheduled"] }, 1, 0] } },
          completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
          overdue: {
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
          dueToday: {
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
          lastAt: { $max: "$followedUpAt" },
        },
      },
    ]),

    // 3. Global Due Summary for filtered slice
    StudentDueFollowUpModel.aggregate([
      { $match: dueMatch },
      {
        $group: {
          _id: null,
          totalCount: { $sum: 1 },
          students: { $addToSet: "$student" },
          pendingCount: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } },
          promisedCount: { $sum: { $cond: [{ $eq: ["$status", "promised"] }, 1, 0] } },
          resolvedCount: { $sum: { $cond: [{ $eq: ["$status", "resolved"] }, 1, 0] } },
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
          totalDueAmount: { $sum: { $ifNull: ["$dueAmount", 0] } },
          totalPromisedAmount: { $sum: { $ifNull: ["$promisedAmount", 0] } },
        },
      },
    ]),

    // 4. Global Student Follow-Up Summary for filtered slice
    StudentFollowUpModel.aggregate([
      { $match: followUpMatch },
      {
        $group: {
          _id: null,
          totalCount: { $sum: 1 },
          students: { $addToSet: "$student" },
          openCount: { $sum: { $cond: [{ $eq: ["$status", "open"] }, 1, 0] } },
          scheduledCount: { $sum: { $cond: [{ $eq: ["$status", "scheduled"] }, 1, 0] } },
          completedCount: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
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
        },
      },
    ]),

    // 5-10. Breakdowns
    StudentDueFollowUpModel.aggregate([
      { $match: dueMatch },
      { $group: { _id: "$outcome", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    StudentDueFollowUpModel.aggregate([
      { $match: dueMatch },
      { $group: { _id: "$status", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    StudentDueFollowUpModel.aggregate([
      { $match: dueMatch },
      { $group: { _id: "$channel", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    StudentFollowUpModel.aggregate([
      { $match: followUpMatch },
      { $group: { _id: "$category", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    StudentFollowUpModel.aggregate([
      { $match: followUpMatch },
      { $group: { _id: "$channel", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    StudentFollowUpModel.aggregate([
      { $match: followUpMatch },
      { $group: { _id: "$outcome", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),

    // 11-12. Daily activity trends (Bangladesh Time UTC+6)
    StudentDueFollowUpModel.aggregate([
      { $match: dueMatch },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$followedUpAt",
              timezone: "+06:00",
            },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    StudentFollowUpModel.aggregate([
      { $match: followUpMatch },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$followedUpAt",
              timezone: "+06:00",
            },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),

    // 13. Available billing months
    StudentDueFollowUpModel.distinct("billingMonth"),

    // 14-17. Detailed logs (latest N matching filters)
    StudentDueFollowUpModel.find(dueMatch)
      .populate("student", "fullName studentId phone whatsappNumber status monthlyFee monthlyDue")
      .populate("createdBy", "fullName email role designation avatar")
      .sort({ followedUpAt: -1, createdAt: -1 })
      .limit(logsLimit)
      .lean(),
    StudentDueFollowUpModel.countDocuments(dueMatch),
    StudentFollowUpModel.find(followUpMatch)
      .populate("student", "fullName studentId phone whatsappNumber status monthlyFee monthlyDue")
      .populate("createdBy", "fullName email role designation avatar")
      .sort({ followedUpAt: -1, createdAt: -1 })
      .limit(logsLimit)
      .lean(),
    StudentFollowUpModel.countDocuments(followUpMatch),
  ]);

  // Merge user-wise rows across Due Follow-Ups and Student Follow-Ups
  interface MutableUserRow extends UserFollowUpReportRow {
    _studentSet: Set<string>;
  }
  const mergedUsers = new Map<string, MutableUserRow>();

  const ensureRow = (uid: string): MutableUserRow => {
    const existing = mergedUsers.get(uid);
    if (existing) return existing;
    const info = userMap.get(uid);
    const created: MutableUserRow = {
      userId: uid,
      fullName: info?.fullName || "Unknown / Deleted User",
      email: info?.email || "",
      role: info?.role || "staff",
      designation: info?.designation || "",
      department: info?.department || "",
      avatar: info?.avatar || "",
      dueCount: 0,
      dueUniqueStudents: 0,
      duePending: 0,
      duePromised: 0,
      dueResolved: 0,
      dueOverdue: 0,
      dueToday: 0,
      dueTotalAmount: 0,
      duePromisedAmount: 0,
      dueResolutionRate: 0,
      dueLastAt: null,
      followUpCount: 0,
      followUpUniqueStudents: 0,
      followUpOpen: 0,
      followUpScheduled: 0,
      followUpCompleted: 0,
      followUpOverdue: 0,
      followUpDueToday: 0,
      followUpCompletionRate: 0,
      followUpLastAt: null,
      totalFollowUps: 0,
      combinedUniqueStudents: 0,
      lastActivityAt: null,
      _studentSet: new Set<string>(),
    };
    mergedUsers.set(uid, created);
    return created;
  };

  // Optionally seed active team users with 0 activity
  if (includeZeroActivity) {
    for (const u of userMap.values()) {
      if (!u.isActive) continue;
      if (allowedUserIds !== null) {
        if (!allowedUserIds.some((id) => id.toString() === u._id)) continue;
      } else if (!isSalesOrCrmRole(u.role)) {
        continue;
      }
      ensureRow(u._id);
    }
  }

  for (const row of dueByUserAgg) {
    if (!row._id) continue;
    const uid = row._id.toString();
    const target = ensureRow(uid);
    target.dueCount = row.count || 0;
    const students: unknown[] = Array.isArray(row.students) ? row.students : [];
    target.dueUniqueStudents = students.length;
    for (const s of students) if (s) target._studentSet.add(String(s));
    target.duePending = row.pending || 0;
    target.duePromised = row.promised || 0;
    target.dueResolved = row.resolved || 0;
    target.dueOverdue = row.overdue || 0;
    target.dueToday = row.dueToday || 0;
    target.dueTotalAmount = Number(row.totalDueAmount) || 0;
    target.duePromisedAmount = Number(row.totalPromisedAmount) || 0;
    target.dueResolutionRate =
      target.dueCount > 0 ? Math.round((target.dueResolved / target.dueCount) * 100) : 0;
    target.dueLastAt = row.lastAt ? new Date(row.lastAt).toISOString() : null;
  }

  for (const row of followUpByUserAgg) {
    if (!row._id) continue;
    const uid = row._id.toString();
    const target = ensureRow(uid);
    target.followUpCount = row.count || 0;
    const students: unknown[] = Array.isArray(row.students) ? row.students : [];
    target.followUpUniqueStudents = students.length;
    for (const s of students) if (s) target._studentSet.add(String(s));
    target.followUpOpen = row.open || 0;
    target.followUpScheduled = row.scheduled || 0;
    target.followUpCompleted = row.completed || 0;
    target.followUpOverdue = row.overdue || 0;
    target.followUpDueToday = row.dueToday || 0;
    target.followUpCompletionRate =
      target.followUpCount > 0 ? Math.round((target.followUpCompleted / target.followUpCount) * 100) : 0;
    target.followUpLastAt = row.lastAt ? new Date(row.lastAt).toISOString() : null;
  }

  let users: UserFollowUpReportRow[] = Array.from(mergedUsers.values()).map((r) => {
    const totalFollowUps = r.dueCount + r.followUpCount;
    const dueTime = r.dueLastAt ? new Date(r.dueLastAt).getTime() : 0;
    const fuTime = r.followUpLastAt ? new Date(r.followUpLastAt).getTime() : 0;
    const maxTime = Math.max(dueTime, fuTime);
    const { _studentSet, ...clean } = r;
    return {
      ...clean,
      totalFollowUps,
      combinedUniqueStudents: _studentSet.size,
      lastActivityAt: maxTime > 0 ? new Date(maxTime).toISOString() : null,
    };
  });

  // Apply search filter on user rows if searching by staff
  const filteredDueLogs = search
    ? dueLogsRaw.filter((log) => {
        const st = log.student as { fullName?: string; studentId?: string; phone?: string } | null;
        const cb = log.createdBy as { fullName?: string; email?: string; role?: string } | null;
        const hay = [
          st?.fullName,
          st?.studentId,
          st?.phone,
          cb?.fullName,
          cb?.email,
          cb?.role,
          log.note,
          log.billingMonth,
          log.outcome,
          log.channel,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(search);
      })
    : dueLogsRaw;

  const filteredFollowUpLogs = search
    ? followUpLogsRaw.filter((log) => {
        const st = log.student as { fullName?: string; studentId?: string; phone?: string } | null;
        const cb = log.createdBy as { fullName?: string; email?: string; role?: string } | null;
        const hay = [
          st?.fullName,
          st?.studentId,
          st?.phone,
          cb?.fullName,
          cb?.email,
          cb?.role,
          log.summary,
          log.category,
          log.outcome,
          log.channel,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(search);
      })
    : followUpLogsRaw;

  if (search) {
    const staffMatchedUsers = users.filter((u) =>
      [u.fullName, u.email, u.role, u.designation, u.department]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(search)
    );
    // Only narrow user table when search matches at least one user; otherwise keep users who appear in matching logs
    if (staffMatchedUsers.length > 0) {
      users = staffMatchedUsers;
    } else {
      const logUserIds = new Set<string>();
      for (const l of filteredDueLogs) {
        const cb = l.createdBy as { _id?: unknown } | null;
        if (cb?._id) logUserIds.add(String(cb._id));
      }
      for (const l of filteredFollowUpLogs) {
        const cb = l.createdBy as { _id?: unknown } | null;
        if (cb?._id) logUserIds.add(String(cb._id));
      }
      users = users.filter((u) => logUserIds.has(u.userId));
    }
  }

  // Sort by total combined follow-ups desc, then dueCount desc, then name
  users.sort(
    (a, b) =>
      b.totalFollowUps - a.totalFollowUps ||
      b.dueCount - a.dueCount ||
      b.followUpCount - a.followUpCount ||
      a.fullName.localeCompare(b.fullName)
  );

  // Build Pie Chart datasets
  const totalFollowUpPieSum = users.reduce((s, u) => s + u.followUpCount, 0);
  const studentFollowUpByUser = users
    .filter((u) => u.followUpCount > 0)
    .sort((a, b) => b.followUpCount - a.followUpCount)
    .map((u) => ({
      userId: u.userId,
      name: u.fullName,
      role: u.role,
      value: u.followUpCount,
      uniqueStudents: u.followUpUniqueStudents,
      completed: u.followUpCompleted,
      scheduled: u.followUpScheduled,
      overdue: u.followUpOverdue,
      percentage: totalFollowUpPieSum > 0 ? Number(((u.followUpCount / totalFollowUpPieSum) * 100).toFixed(1)) : 0,
    }));

  const totalDuePieSum = users.reduce((s, u) => s + u.dueCount, 0);
  const dueFollowUpByUser = users
    .filter((u) => u.dueCount > 0)
    .sort((a, b) => b.dueCount - a.dueCount)
    .map((u) => ({
      userId: u.userId,
      name: u.fullName,
      role: u.role,
      value: u.dueCount,
      uniqueStudents: u.dueUniqueStudents,
      resolved: u.dueResolved,
      pending: u.duePending + u.duePromised,
      overdue: u.dueOverdue,
      dueAmount: u.dueTotalAmount,
      promisedAmount: u.duePromisedAmount,
      percentage: totalDuePieSum > 0 ? Number(((u.dueCount / totalDuePieSum) * 100).toFixed(1)) : 0,
    }));

  const combinedByUser = users
    .filter((u) => u.totalFollowUps > 0)
    .slice(0, 15)
    .map((u) => ({
      userId: u.userId,
      name: u.fullName,
      shortName: u.fullName.split(" ").slice(0, 2).join(" "),
      studentFollowUps: u.followUpCount,
      dueFollowUps: u.dueCount,
      total: u.totalFollowUps,
    }));

  // Merge daily trends
  const dailyMap = new Map<string, { date: string; dueCount: number; followUpCount: number }>();
  for (const d of dueDailyAgg) {
    if (!d._id) continue;
    dailyMap.set(d._id, { date: d._id, dueCount: d.count || 0, followUpCount: 0 });
  }
  for (const f of followUpDailyAgg) {
    if (!f._id) continue;
    const prev = dailyMap.get(f._id) || { date: f._id, dueCount: 0, followUpCount: 0 };
    prev.followUpCount = f.count || 0;
    dailyMap.set(f._id, prev);
  }
  const dailyTrend = Array.from(dailyMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((item) => {
      const parsed = new Date(`${item.date}T00:00:00+06:00`);
      const label = isNaN(parsed.getTime())
        ? item.date
        : parsed.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      return {
        ...item,
        label,
        total: item.dueCount + item.followUpCount,
      };
    });

  // Global KPIs
  const dSum = dueSummaryAgg[0] || {};
  const fSum = followUpSummaryAgg[0] || {};
  const dueTotal = Number(dSum.totalCount) || 0;
  const dueResolved = Number(dSum.resolvedCount) || 0;
  const fuTotal = Number(fSum.totalCount) || 0;
  const fuCompleted = Number(fSum.completedCount) || 0;

  const activeUsersCount = users.filter((u) => u.totalFollowUps > 0).length;

  return {
    kpis: {
      totalCombinedFollowUps: dueTotal + fuTotal,
      activeUsersCount,
      due: {
        totalCount: dueTotal,
        uniqueStudentsCount: Array.isArray(dSum.students) ? dSum.students.length : 0,
        pendingCount: Number(dSum.pendingCount) || 0,
        promisedCount: Number(dSum.promisedCount) || 0,
        resolvedCount: dueResolved,
        overdueCount: Number(dSum.overdueCount) || 0,
        dueTodayCount: Number(dSum.dueTodayCount) || 0,
        totalDueAmount: Number(dSum.totalDueAmount) || 0,
        totalPromisedAmount: Number(dSum.totalPromisedAmount) || 0,
        resolutionRate: dueTotal > 0 ? Math.round((dueResolved / dueTotal) * 100) : 0,
      },
      studentFollowUp: {
        totalCount: fuTotal,
        uniqueStudentsCount: Array.isArray(fSum.students) ? fSum.students.length : 0,
        openCount: Number(fSum.openCount) || 0,
        scheduledCount: Number(fSum.scheduledCount) || 0,
        completedCount: fuCompleted,
        overdueCount: Number(fSum.overdueCount) || 0,
        dueTodayCount: Number(fSum.dueTodayCount) || 0,
        completionRate: fuTotal > 0 ? Math.round((fuCompleted / fuTotal) * 100) : 0,
      },
    },
    users,
    charts: {
      studentFollowUpByUser,
      dueFollowUpByUser,
      combinedByUser,
      dueByOutcome: dueOutcomeAgg.map((r: { _id: string; count: number }) => ({
        key: r._id || "other",
        count: r.count || 0,
      })),
      dueByStatus: dueStatusAgg.map((r: { _id: string; count: number }) => ({
        key: r._id || "pending",
        count: r.count || 0,
      })),
      dueByChannel: dueChannelAgg.map((r: { _id: string; count: number }) => ({
        key: r._id || "other",
        count: r.count || 0,
      })),
      followUpByCategory: followUpCategoryAgg.map((r: { _id: string; count: number }) => ({
        key: r._id || "general",
        count: r.count || 0,
      })),
      followUpByChannel: followUpChannelAgg.map((r: { _id: string; count: number }) => ({
        key: r._id || "other",
        count: r.count || 0,
      })),
      followUpByOutcome: followUpOutcomeAgg.map((r: { _id: string; count: number }) => ({
        key: r._id || "connected",
        count: r.count || 0,
      })),
      dailyTrend,
    },
    filterOptions: {
      users: Array.from(userMap.values())
        .filter((u) => u.isActive)
        .map((u) => ({
          _id: u._id,
          fullName: u.fullName,
          role: u.role,
          designation: u.designation,
        })),
      roles: Array.from(distinctRoles).sort((a, b) => a.localeCompare(b)),
      billingMonths: buildRecentMonthChoices(distinctBillingMonths as string[]),
      channels: Array.from(new Set([...FOLLOWUP_CHANNELS, ...DUE_FOLLOWUP_CHANNELS])),
      categories: [...FOLLOWUP_CATEGORIES],
      dueOutcomes: [...DUE_FOLLOWUP_OUTCOMES],
      followUpOutcomes: [...FOLLOWUP_OUTCOMES],
    },
    dueLogs: filteredDueLogs,
    dueLogsTotal: search ? filteredDueLogs.length : dueLogsTotal,
    followUpLogs: filteredFollowUpLogs,
    followUpLogsTotal: search ? filteredFollowUpLogs.length : followUpLogsTotal,
  };
}
