import mongoose from "mongoose";
import { dbConnect } from "@/service/mongo";
import { ClassSessionModel } from "@/model/class-model";
import { TeacherModel } from "@/model/teacher-model";
import { StudentModel } from "@/model/student-model";
import { CourseModel } from "@/model/course-model";
import { ScheduleModel } from "@/model/schedule-model";
import { escapeRegex } from "@/lib/utils";
import { ACADEMY_UTC_OFFSET_MINS, academyClock, dateKeyOf, weekdayOfDateKey } from "@/lib/student-dashboard-shared";
import type { ScheduleTimes, SlotDay } from "@/lib/teacher-slot-shared";
import { classesInMonth, weeklyClassesOf, type WeeklyClass } from "@/lib/teacher-salary-calculator";

const BD_OFFSET_MS = 6 * 60 * 60 * 1000;

export const CLASS_STATUSES = ["scheduled", "in-progress", "completed", "cancelled", "paused"] as const;
export type ClassStatusVal = (typeof CLASS_STATUSES)[number];
export const CLASS_TYPES = ["regular", "retake", "makeup"] as const;
export type ClassTypeVal = (typeof CLASS_TYPES)[number];
export const ATTENDANCE_VALUES = ["present", "absent", "not-marked"] as const;
export type AttendanceVal = (typeof ATTENDANCE_VALUES)[number];
export const DAYS_OF_WEEK = [
  "saturday",
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
] as const;
export type DayOfWeekVal = (typeof DAYS_OF_WEEK)[number];

function normalizeEnum<T extends readonly string[]>(val: unknown, allowed: T, fallback: T[number]): T[number] {
  const s = String(val ?? "").trim().toLowerCase();
  return (allowed as readonly string[]).includes(s) ? (s as T[number]) : fallback;
}

function isValidObjectId(val: unknown): val is string {
  return typeof val === "string" && mongoose.isValidObjectId(val.trim());
}

function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function minutesToTime(mins: number): string {
  const normalized = ((mins % (24 * 60)) + 24 * 60) % (24 * 60);
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function parseBdDateBound(dateStr: string | undefined, endOfDay: boolean): Date | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]) - 1;
    const d = Number(ymd[3]);
    const startUtc = Date.UTC(y, m, d, 0, 0, 0, 0) - BD_OFFSET_MS;
    return new Date(endOfDay ? startUtc + 24 * 60 * 60 * 1000 - 1 : startUtc);
  }
  const parsed = new Date(trimmed);
  return isNaN(parsed.getTime()) ? null : parsed;
}

const POPULATE_FIELDS = [
  { path: "teacher", select: "fullName teacherId avatar phone gender designation status" },
  { path: "student", select: "fullName studentId avatar phone gender status" },
  { path: "course", select: "title courseId level thumbnail" },
];

export interface AdminClassListFilters {
  page?: number;
  limit?: number;
  search?: string;
  teacherId?: string;
  studentId?: string;
  courseId?: string;
  status?: string;
  classType?: string;
  studentAttendance?: string;
  dayOfWeek?: string;
  month?: string;
  fromDate?: string;
  toDate?: string;
  sortBy?: string;
  teacherActivity?: string;
  withMeta?: boolean;
  /** Only the class rows (for exports): no status summary or routine overview, and up to 500 rows per page */
  lite?: boolean;
}

export interface TeacherClassBreakdownRow {
  teacherId: string;
  teacherCode: string;
  fullName: string;
  avatar: string;
  phone: string;
  designation: string;
  status: string;
  assignedStudents: number;
  scheduledStudents: number;
  unscheduledStudents: number;
  monthTotalClasses: number;
  occurredClasses: number;
  doneClasses: number;
  countedDoneClasses: number;
  missedClasses: number;
  remainingClasses: number;
  scheduledSessions: number;
  liveSessions: number;
  cancelledSessions: number;
  presentCount: number;
  absentCount: number;
  completionRate: number;
  activityState: "missed" | "no-class" | "on-track" | "no-routine";
}

export interface MonthlyRoutineOverview {
  month: string;
  monthTotalRoutineClasses: number;
  occurredRoutineClasses: number;
  doneClasses: number;
  countedDoneClasses: number;
  missedClasses: number;
  remainingRoutineClasses: number;
  sessionsCreatedTotal: number;
  cancelledSessions: number;
  scheduledStudentsTotal: number;
  unscheduledStudentsTotal: number;
  totalTeachers: number;
  teachersWithMissedCount: number;
  teachersWithZeroDoneCount: number;
  teachersOnTrackCount: number;
  teachersNoRoutineCount: number;
}

interface HistoryItem {
  teacher?: mongoose.Types.ObjectId | string | null;
  assignedAt?: Date | string | null;
  unassignedAt?: Date | string | null;
}

interface StudentForRoutine {
  _id: mongoose.Types.ObjectId;
  teacherId?: mongoose.Types.ObjectId | null;
  course?: mongoose.Types.ObjectId | null;
  status?: string;
  createdAt?: Date | string | null;
  admissionDate?: Date | string | null;
  classStartingDate?: Date | string | null;
  teacherHistory?: HistoryItem[];
}

interface ScheduleForRoutine extends ScheduleTimes {
  teacher?: mongoose.Types.ObjectId;
  student?: mongoose.Types.ObjectId;
  course?: mongoose.Types.ObjectId;
  isActive?: boolean;
}

function toValidDate(val: unknown): Date | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val as string | number);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Counts how many scheduled routine classes for `weekly` fell due in `month` up to `clock` (now),
 * bounded by `[activeFromKey, activeUntilKey]` so days before a mid-month assignment or after an
 * unassignment are never counted as missed.
 */
function countOccurredRoutineClasses(
  weekly: WeeklyClass[],
  month: string,
  clock: ReturnType<typeof academyClock>,
  activeFromKey: string | null,
  activeUntilKey: string | null
): number {
  if (weekly.length === 0) return 0;
  if (month > clock.monthKey) return 0;

  const [year, monthNo] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNo, 0)).getUTCDate();

  const slotsByDay = new Map<SlotDay, WeeklyClass[]>();
  for (const slot of weekly) {
    const arr = slotsByDay.get(slot.day);
    if (arr) arr.push(slot);
    else slotsByDay.set(slot.day, [slot]);
  }

  let occurred = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dateKey = `${month}-${String(d).padStart(2, "0")}`;
    if (month === clock.monthKey && dateKey > clock.dateKey) break;
    if (activeFromKey && dateKey < activeFromKey) continue;
    if (activeUntilKey && dateKey > activeUntilKey) continue;

    const daySlots = slotsByDay.get(weekdayOfDateKey(dateKey));
    if (!daySlots || daySlots.length === 0) continue;

    if (dateKey < clock.dateKey) {
      occurred += daySlots.length;
    } else if (dateKey === clock.dateKey) {
      // Today: only count a class as "occurred / due" once its scheduled end time has passed
      for (const s of daySlots) {
        const endMins = s.endMins ?? (s.startMins !== null ? s.startMins + 45 : 24 * 60);
        if (clock.minutes >= endMins) {
          occurred++;
        }
      }
    }
  }
  return occurred;
}

async function computeMonthlyRoutineAndTeacherBreakdown(
  rawMonth: string,
  courseIdFilter?: string
): Promise<{
  routineOverview: MonthlyRoutineOverview;
  teacherBreakdown: TeacherClassBreakdownRow[];
}> {
  const clock = academyClock();
  const targetMonth = rawMonth && /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : clock.monthKey;
  const isCurrentOrFutureMonth = targetMonth >= clock.monthKey;

  const [yr, mo] = targetMonth.split("-").map(Number);
  const offsetMs = ACADEMY_UTC_OFFSET_MINS * 60_000;
  const monthStart = new Date(Date.UTC(yr, mo - 1, 1) - offsetMs);
  const monthEnd = new Date(Date.UTC(yr, mo, 1) - offsetMs);

  const courseObjId =
    courseIdFilter && courseIdFilter !== "all" && isValidObjectId(courseIdFilter)
      ? new mongoose.Types.ObjectId(courseIdFilter)
      : null;

  const [allTeachers, sessionAgg, candidateStudents] = await Promise.all([
    TeacherModel.find({ status: { $nin: ["terminated"] } })
      .select("_id teacherId fullName avatar phone designation status")
      .sort({ fullName: 1 })
      .lean<{
        _id: mongoose.Types.ObjectId;
        teacherId?: string;
        fullName?: string;
        avatar?: string;
        phone?: string;
        designation?: string;
        status?: string;
      }[]>(),
    ClassSessionModel.aggregate<{
      _id: { teacher: mongoose.Types.ObjectId; student: mongoose.Types.ObjectId };
      total: number;
      completed: number;
      scheduled: number;
      live: number;
      cancelled: number;
      present: number;
      absent: number;
    }>([
      {
        $match: {
          ...(courseObjId ? { course: courseObjId } : {}),
          $or: [
            { startedAt: { $gte: monthStart, $lt: monthEnd } },
            { startedAt: null, createdAt: { $gte: monthStart, $lt: monthEnd } },
          ],
        },
      },
      {
        $group: {
          _id: { teacher: "$teacher", student: "$student" },
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
          scheduled: { $sum: { $cond: [{ $eq: ["$status", "scheduled"] }, 1, 0] } },
          live: { $sum: { $cond: [{ $in: ["$status", ["in-progress", "paused"]] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] } },
          present: { $sum: { $cond: [{ $eq: ["$studentAttendance", "present"] }, 1, 0] } },
          absent: { $sum: { $cond: [{ $eq: ["$studentAttendance", "absent"] }, 1, 0] } },
        },
      },
    ]),
    StudentModel.find({
      status: { $nin: ["discontinued", "discontinue"] },
      ...(courseObjId ? { course: courseObjId } : {}),
      $or: [{ teacherId: { $ne: null } }, { "teacherHistory.0": { $exists: true } }],
    })
      .select("_id teacherId course status createdAt admissionDate classStartingDate teacherHistory")
      .lean<StudentForRoutine[]>(),
  ]);

  const teacherMap = new Map(allTeachers.map((t) => [String(t._id), t]));
  const teacherIds = allTeachers.map((t) => t._id);

  // Pair stats from ClassSessionModel + per-teacher session totals
  const pairSessionMap = new Map<string, { completed: number }>();
  const teacherSessionTotals = new Map<
    string,
    {
      total: number;
      completed: number;
      scheduled: number;
      live: number;
      cancelled: number;
      present: number;
      absent: number;
    }
  >();
  const sessionTeachersByStudent = new Map<string, Set<string>>();

  for (const row of sessionAgg) {
    if (!row._id?.teacher) continue;
    const tid = String(row._id.teacher);
    const sid = row._id.student ? String(row._id.student) : "";
    if (sid) {
      pairSessionMap.set(`${tid}:${sid}`, { completed: row.completed });
      const sSet = sessionTeachersByStudent.get(sid);
      if (sSet) sSet.add(tid);
      else sessionTeachersByStudent.set(sid, new Set([tid]));
    }
    const prev = teacherSessionTotals.get(tid) || {
      total: 0,
      completed: 0,
      scheduled: 0,
      live: 0,
      cancelled: 0,
      present: 0,
      absent: 0,
    };
    prev.total += row.total;
    prev.completed += row.completed;
    prev.scheduled += row.scheduled;
    prev.live += row.live;
    prev.cancelled += row.cancelled;
    prev.present += row.present;
    prev.absent += row.absent;
    teacherSessionTotals.set(tid, prev);
  }

  // Match students to teachers during `targetMonth` with `[activeFromKey, activeUntilKey]` window
  interface MatchedStudentWindow {
    student: StudentForRoutine;
    activeFromKey: string | null;
    activeUntilKey: string | null;
  }
  const studentsByTeacher = new Map<string, MatchedStudentWindow[]>();
  const activeStudentIds = new Set<string>();

  for (const s of candidateStudents) {
    const sid = String(s._id);
    const currentTid = s.teacherId ? String(s.teacherId) : "";
    const fallbackStart =
      toValidDate(s.admissionDate) ?? toValidDate(s.classStartingDate) ?? toValidDate(s.createdAt);

    const rawHist = Array.isArray(s.teacherHistory) ? s.teacherHistory : [];
    const sortedHist = rawHist
      .filter((h) => Boolean(h?.teacher))
      .map((h) => ({
        tid: String(h.teacher),
        assignedAt: toValidDate(h.assignedAt) ?? fallbackStart,
        unassignedAt: toValidDate(h.unassignedAt),
      }))
      .sort((a, b) => (a.assignedAt?.getTime() ?? 0) - (b.assignedAt?.getTime() ?? 0));

    const connectedTids = new Set<string>();
    if (currentTid && teacherMap.has(currentTid)) connectedTids.add(currentTid);
    for (const h of sortedHist) if (teacherMap.has(h.tid)) connectedTids.add(h.tid);
    const clsTids = sessionTeachersByStudent.get(sid);
    if (clsTids) for (const tid of clsTids) if (teacherMap.has(tid)) connectedTids.add(tid);

    for (const tid of connectedTids) {
      const hadCompleted = (pairSessionMap.get(`${tid}:${sid}`)?.completed ?? 0) > 0;
      const entries = sortedHist.filter((h) => h.tid === tid);

      let matched = false;
      let earliestFrom: Date | null = null;
      let latestUntil: Date | null = null;
      let hasOpenUntil = false;

      if (entries.length > 0) {
        for (let i = 0; i < sortedHist.length; i++) {
          const entry = sortedHist[i];
          if (entry.tid !== tid) continue;
          const sAt = entry.assignedAt;
          let eAt = entry.unassignedAt;
          if (!eAt && i + 1 < sortedHist.length && sortedHist[i + 1].assignedAt) {
            eAt = sortedHist[i + 1].assignedAt;
          }
          const startsOk = !sAt || sAt.getTime() < monthEnd.getTime();
          const endsOk = !eAt || eAt.getTime() > monthStart.getTime();
          if (startsOk && endsOk) {
            if (!eAt && currentTid !== tid && isCurrentOrFutureMonth) continue;
            matched = true;
            if (sAt && (!earliestFrom || sAt.getTime() < earliestFrom.getTime())) earliestFrom = sAt;
            if (!eAt) hasOpenUntil = true;
            else if (!latestUntil || eAt.getTime() > latestUntil.getTime()) latestUntil = eAt;
          }
        }
      } else if (currentTid === tid) {
        if (isCurrentOrFutureMonth || !fallbackStart || fallbackStart.getTime() < monthEnd.getTime()) {
          matched = true;
          earliestFrom = fallbackStart;
          hasOpenUntil = true;
        }
      }

      if (isCurrentOrFutureMonth && currentTid === tid) {
        matched = true;
        hasOpenUntil = true;
      }
      if (hadCompleted) {
        matched = true;
      }

      if (matched) {
        activeStudentIds.add(sid);
        const w: MatchedStudentWindow = {
          student: s,
          activeFromKey: earliestFrom ? dateKeyOf(earliestFrom) : null,
          activeUntilKey: hasOpenUntil ? null : latestUntil ? dateKeyOf(latestUntil) : null,
        };
        const arr = studentsByTeacher.get(tid);
        if (arr) arr.push(w);
        else studentsByTeacher.set(tid, [w]);
      }
    }
  }

  // Batch load schedules for matched students
  const studentObjIds = Array.from(activeStudentIds).map((id) => new mongoose.Types.ObjectId(id));
  const schedules =
    studentObjIds.length > 0
      ? await ScheduleModel.find({
          teacher: { $in: teacherIds },
          student: { $in: studentObjIds },
          ...(courseObjId ? { course: courseObjId } : {}),
        })
          .select("teacher student course isActive dayOfWeek weekly_days_list day_times startTime endTime duration")
          .sort({ isActive: 1, updatedAt: 1 })
          .lean<ScheduleForRoutine[]>()
      : [];

  const scheduleMap = new Map<string, ScheduleForRoutine>();
  for (const sch of schedules) {
    if (sch.teacher && sch.student) {
      scheduleMap.set(`${String(sch.teacher)}:${String(sch.student)}`, sch);
    }
  }

  // Build per-teacher breakdown rows
  let monthTotalRoutineClasses = 0;
  let occurredRoutineClasses = 0;
  let doneClassesTotal = 0;
  let countedDoneClassesTotal = 0;
  let missedClassesTotal = 0;
  let remainingRoutineClassesTotal = 0;
  let sessionsCreatedTotal = 0;
  let cancelledSessionsTotal = 0;
  let scheduledStudentsTotal = 0;
  let unscheduledStudentsTotal = 0;

  const teacherBreakdown: TeacherClassBreakdownRow[] = [];

  for (const t of allTeachers) {
    const tid = String(t._id);
    const windows = studentsByTeacher.get(tid) || [];
    const sessStats = teacherSessionTotals.get(tid) || {
      total: 0,
      completed: 0,
      scheduled: 0,
      live: 0,
      cancelled: 0,
      present: 0,
      absent: 0,
    };

    // Skip inactive/on-leave teachers who have neither students nor sessions in this month
    if (t.status !== "active" && windows.length === 0 && sessStats.total === 0) {
      continue;
    }

    let tMonthTotal = 0;
    let tOccurred = 0;
    let tCountedDone = 0;
    let tMissed = 0;
    let tRemaining = 0;
    let tScheduledStu = 0;
    let tUnscheduledStu = 0;

    for (const w of windows) {
      const sid = String(w.student._id);
      const sch = scheduleMap.get(`${tid}:${sid}`) ?? null;
      const weekly = weeklyClassesOf(sch);
      const stuDone = pairSessionMap.get(`${tid}:${sid}`)?.completed ?? 0;

      if (weekly.length > 0) {
        tScheduledStu++;
        const fullMonthCount = classesInMonth(weekly, targetMonth);
        const occurredCount = countOccurredRoutineClasses(
          weekly,
          targetMonth,
          clock,
          w.activeFromKey,
          w.activeUntilKey
        );
        const cappedDone = Math.min(stuDone, fullMonthCount);
        const stuMissed = Math.max(0, occurredCount - stuDone);
        const stuRemaining = Math.max(0, fullMonthCount - cappedDone);

        tMonthTotal += fullMonthCount;
        tOccurred += occurredCount;
        tCountedDone += cappedDone;
        tMissed += stuMissed;
        tRemaining += stuRemaining;
      } else {
        tUnscheduledStu++;
      }
    }

    const doneClasses = sessStats.completed;
    const completionRate =
      tOccurred > 0
        ? Math.min(100, Math.round((doneClasses / tOccurred) * 100))
        : doneClasses > 0
          ? 100
          : 0;

    let activityState: TeacherClassBreakdownRow["activityState"] = "on-track";
    if (windows.length > 0 && doneClasses === 0 && (tOccurred > 0 || tMonthTotal > 0)) {
      activityState = "no-class";
    } else if (tMissed > 0) {
      activityState = "missed";
    } else if (tMonthTotal === 0) {
      activityState = "no-routine";
    }

    teacherBreakdown.push({
      teacherId: tid,
      teacherCode: t.teacherId || "",
      fullName: t.fullName || "Unnamed Teacher",
      avatar: t.avatar || "",
      phone: t.phone || "",
      designation: t.designation || "",
      status: t.status || "active",
      assignedStudents: windows.length,
      scheduledStudents: tScheduledStu,
      unscheduledStudents: tUnscheduledStu,
      monthTotalClasses: tMonthTotal,
      occurredClasses: tOccurred,
      doneClasses,
      countedDoneClasses: tCountedDone,
      missedClasses: tMissed,
      remainingClasses: tRemaining,
      scheduledSessions: sessStats.scheduled,
      liveSessions: sessStats.live,
      cancelledSessions: sessStats.cancelled,
      presentCount: sessStats.present,
      absentCount: sessStats.absent,
      completionRate,
      activityState,
    });

    monthTotalRoutineClasses += tMonthTotal;
    occurredRoutineClasses += tOccurred;
    doneClassesTotal += doneClasses;
    countedDoneClassesTotal += tCountedDone;
    missedClassesTotal += tMissed;
    remainingRoutineClassesTotal += tRemaining;
    sessionsCreatedTotal += sessStats.total;
    cancelledSessionsTotal += sessStats.cancelled;
    scheduledStudentsTotal += tScheduledStu;
    unscheduledStudentsTotal += tUnscheduledStu;
  }

  // Sort default: highest missed first, then 0-done with students, then highest month total
  teacherBreakdown.sort(
    (a, b) =>
      b.missedClasses - a.missedClasses ||
      b.monthTotalClasses - a.monthTotalClasses ||
      a.fullName.localeCompare(b.fullName)
  );

  const teachersWithMissedCount = teacherBreakdown.filter((r) => r.missedClasses > 0).length;
  const teachersWithZeroDoneCount = teacherBreakdown.filter(
    (r) => r.assignedStudents > 0 && r.doneClasses === 0
  ).length;
  const teachersOnTrackCount = teacherBreakdown.filter((r) => r.activityState === "on-track").length;
  const teachersNoRoutineCount = teacherBreakdown.filter((r) => r.activityState === "no-routine").length;

  return {
    routineOverview: {
      month: targetMonth,
      monthTotalRoutineClasses,
      occurredRoutineClasses,
      doneClasses: doneClassesTotal,
      countedDoneClasses: countedDoneClassesTotal,
      missedClasses: missedClassesTotal,
      remainingRoutineClasses: remainingRoutineClassesTotal,
      sessionsCreatedTotal,
      cancelledSessions: cancelledSessionsTotal,
      scheduledStudentsTotal,
      unscheduledStudentsTotal,
      totalTeachers: teacherBreakdown.length,
      teachersWithMissedCount,
      teachersWithZeroDoneCount,
      teachersOnTrackCount,
      teachersNoRoutineCount,
    },
    teacherBreakdown,
  };
}

export async function getAdminTeacherClasses(filters: AdminClassListFilters = {}) {
  await dbConnect();

  const lite = Boolean(filters.lite);
  const page = Math.max(1, Math.floor(Number(filters.page) || 1));
  const limit = Math.max(1, Math.min(lite ? 500 : 100, Math.floor(Number(filters.limit) || 15)));
  const skip = (page - 1) * limit;

  const search = String(filters.search || "").trim();
  const teacherId = String(filters.teacherId || "").trim();
  const studentId = String(filters.studentId || "").trim();
  const courseId = String(filters.courseId || "").trim();
  const status = String(filters.status || "all").trim().toLowerCase();
  const classType = String(filters.classType || "all").trim().toLowerCase();
  const studentAttendance = String(filters.studentAttendance || "all").trim().toLowerCase();
  const dayOfWeek = String(filters.dayOfWeek || "all").trim().toLowerCase();
  const month = String(filters.month || "").trim();
  const sortBy = String(filters.sortBy || "newest").trim();
  const teacherActivity = String(filters.teacherActivity || "all").trim().toLowerCase();

  // Compute monthly routine + occurred + missed breakdown per teacher
  const effectiveRoutineMonth =
    month && /^\d{4}-\d{2}$/.test(month)
      ? month
      : filters.fromDate && /^\d{4}-\d{2}/.test(filters.fromDate)
        ? filters.fromDate.slice(0, 7)
        : "";
  // A lite request needs the routine breakdown only to resolve a teacher-activity filter
  const needsRoutine = !lite || (teacherActivity !== "all" && !(teacherId && teacherId !== "all" && isValidObjectId(teacherId)));
  const routineData = needsRoutine ? await computeMonthlyRoutineAndTeacherBreakdown(effectiveRoutineMonth, courseId) : null;

  const andConditions: Record<string, unknown>[] = [];

  if (teacherId && teacherId !== "all" && isValidObjectId(teacherId)) {
    andConditions.push({ teacher: new mongoose.Types.ObjectId(teacherId) });
  } else if (teacherActivity && teacherActivity !== "all") {
    const matchingTids = (routineData?.teacherBreakdown ?? [])
      .filter((row) => {
        if (teacherActivity === "missed") return row.missedClasses > 0;
        if (teacherActivity === "no-class") return row.assignedStudents > 0 && row.doneClasses === 0;
        if (teacherActivity === "on-track") return row.activityState === "on-track";
        if (teacherActivity === "no-routine") return row.activityState === "no-routine";
        return true;
      })
      .map((row) => new mongoose.Types.ObjectId(row.teacherId));
    andConditions.push({ teacher: { $in: matchingTids } });
  }
  if (studentId && studentId !== "all" && isValidObjectId(studentId)) {
    andConditions.push({ student: new mongoose.Types.ObjectId(studentId) });
  }
  if (courseId && courseId !== "all" && isValidObjectId(courseId)) {
    andConditions.push({ course: new mongoose.Types.ObjectId(courseId) });
  }
  if (classType && classType !== "all" && (CLASS_TYPES as readonly string[]).includes(classType)) {
    andConditions.push({ classType });
  }
  if (
    studentAttendance &&
    studentAttendance !== "all" &&
    (ATTENDANCE_VALUES as readonly string[]).includes(studentAttendance)
  ) {
    andConditions.push({ studentAttendance });
  }
  if (dayOfWeek && dayOfWeek !== "all" && (DAYS_OF_WEEK as readonly string[]).includes(dayOfWeek)) {
    andConditions.push({ dayOfWeek });
  }

  // Month filter (YYYY-MM in Bangladesh Time UTC+6)
  if (month && month !== "all" && /^\d{4}-\d{2}$/.test(month)) {
    const [yr, mo] = month.split("-").map(Number);
    const startOfMonth = new Date(Date.UTC(yr, mo - 1, 1, 0, 0, 0, 0) - BD_OFFSET_MS);
    const endOfMonth = new Date(Date.UTC(yr, mo, 1, 0, 0, 0, 0) - BD_OFFSET_MS);
    andConditions.push({
      $or: [
        { startedAt: { $gte: startOfMonth, $lt: endOfMonth } },
        { startedAt: null, createdAt: { $gte: startOfMonth, $lt: endOfMonth } },
      ],
    });
  }

  // Custom date range filter (Bangladesh Time UTC+6)
  const fromObj = parseBdDateBound(filters.fromDate, false);
  const toObj = parseBdDateBound(filters.toDate, true);
  if (fromObj || toObj) {
    const range: Record<string, Date> = {};
    if (fromObj) range.$gte = fromObj;
    if (toObj) range.$lte = toObj;
    andConditions.push({
      $or: [
        { startedAt: range },
        { startedAt: null, createdAt: range },
      ],
    });
  }

  // Search across classId, topic, notes, teacher, student, course
  if (search) {
    const escaped = escapeRegex(search);
    const regex = new RegExp(escaped, "i");
    const [matchedTeachers, matchedStudents, matchedCourses] = await Promise.all([
      TeacherModel.find({
        $or: [{ fullName: regex }, { teacherId: regex }, { phone: regex }],
      })
        .select("_id")
        .limit(200)
        .lean(),
      StudentModel.find({
        $or: [{ fullName: regex }, { studentId: regex }, { phone: regex }],
      })
        .select("_id")
        .limit(200)
        .lean(),
      CourseModel.find({
        $or: [{ title: regex }, { courseId: regex }],
      })
        .select("_id")
        .limit(100)
        .lean(),
    ]);

    const searchOr: Record<string, unknown>[] = [
      { classId: regex },
      { topic: regex },
      { notes: regex },
    ];
    if (matchedTeachers.length > 0) {
      searchOr.push({ teacher: { $in: matchedTeachers.map((t) => t._id) } });
    }
    if (matchedStudents.length > 0) {
      searchOr.push({ student: { $in: matchedStudents.map((s) => s._id) } });
    }
    if (matchedCourses.length > 0) {
      searchOr.push({ course: { $in: matchedCourses.map((c) => c._id) } });
    }
    andConditions.push({ $or: searchOr });
  }

  // Base query without status (used for status summary counts so status cards stay informative!)
  const baseQuery: Record<string, unknown> =
    andConditions.length > 0 ? { $and: [...andConditions] } : {};

  // Final list query including status filter
  const listConditions = [...andConditions];
  if (status && status !== "all") {
    if (status === "live") {
      listConditions.push({ status: { $in: ["in-progress", "paused"] } });
    } else if ((CLASS_STATUSES as readonly string[]).includes(status)) {
      listConditions.push({ status });
    }
  }
  const listQuery: Record<string, unknown> =
    listConditions.length > 0 ? { $and: listConditions } : {};

  // Sort option
  let sortSpec: Record<string, 1 | -1> = { createdAt: -1 };
  if (sortBy === "oldest") sortSpec = { createdAt: 1 };
  else if (sortBy === "startTime") sortSpec = { startTime: 1, createdAt: -1 };
  else if (sortBy === "duration") sortSpec = { duration: -1, createdAt: -1 };

  const [classes, total, summaryAgg, metaResult] = await Promise.all([
    ClassSessionModel.find(listQuery)
      .sort(sortSpec)
      .skip(skip)
      .limit(limit)
      .populate(POPULATE_FIELDS)
      .lean(),
    ClassSessionModel.countDocuments(listQuery),
    lite
      ? Promise.resolve([])
      : ClassSessionModel.aggregate([
          { $match: baseQuery },
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              scheduled: { $sum: { $cond: [{ $eq: ["$status", "scheduled"] }, 1, 0] } },
              inProgress: { $sum: { $cond: [{ $eq: ["$status", "in-progress"] }, 1, 0] } },
              paused: { $sum: { $cond: [{ $eq: ["$status", "paused"] }, 1, 0] } },
              completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
              cancelled: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] } },
              present: { $sum: { $cond: [{ $eq: ["$studentAttendance", "present"] }, 1, 0] } },
              absent: { $sum: { $cond: [{ $eq: ["$studentAttendance", "absent"] }, 1, 0] } },
              notMarked: { $sum: { $cond: [{ $eq: ["$studentAttendance", "not-marked"] }, 1, 0] } },
            },
          },
        ]),
    filters.withMeta
      ? Promise.all([
          TeacherModel.find({})
            .select("_id fullName teacherId status")
            .sort({ fullName: 1 })
            .lean(),
          CourseModel.find({})
            .select("_id title courseId level isActive")
            .sort({ title: 1 })
            .lean(),
          StudentModel.find({ status: { $nin: ["discontinued", "discontinue"] } })
            .select("_id fullName studentId teacherId course status")
            .sort({ fullName: 1 })
            .limit(1500)
            .lean(),
        ])
      : Promise.resolve(null),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const rawSummary = summaryAgg[0] || {};

  return {
    classes,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
    summary: {
      total: rawSummary.total || 0,
      scheduled: rawSummary.scheduled || 0,
      inProgress: rawSummary.inProgress || 0,
      paused: rawSummary.paused || 0,
      live: (rawSummary.inProgress || 0) + (rawSummary.paused || 0),
      completed: rawSummary.completed || 0,
      cancelled: rawSummary.cancelled || 0,
      present: rawSummary.present || 0,
      absent: rawSummary.absent || 0,
      notMarked: rawSummary.notMarked || 0,
    },
    ...(routineData && !lite
      ? { routineOverview: routineData.routineOverview, teacherBreakdown: routineData.teacherBreakdown }
      : {}),
    ...(metaResult
      ? {
          filterOptions: {
            teachers: metaResult[0],
            courses: metaResult[1],
            students: metaResult[2],
          },
        }
      : {}),
  };
}

export interface CreateOrUpdateClassInput {
  teacherId?: string;
  studentId?: string;
  courseId?: string;
  dayOfWeek?: string;
  startTime?: string;
  endTime?: string;
  duration?: number;
  actualDuration?: number | null;
  classType?: string;
  status?: string;
  studentAttendance?: string;
  topic?: string;
  meetLink?: string | null;
  notes?: string;
  startedAt?: string | Date | null;
  endedAt?: string | Date | null;
}

export async function createAdminTeacherClass(input: CreateOrUpdateClassInput) {
  await dbConnect();

  if (!isValidObjectId(input.teacherId)) throw new Error("Valid teacher is required");
  if (!isValidObjectId(input.studentId)) throw new Error("Valid student is required");
  if (!isValidObjectId(input.courseId)) throw new Error("Valid course is required");

  const rawDay = String(input.dayOfWeek || "").trim().toLowerCase();
  if (!(DAYS_OF_WEEK as readonly string[]).includes(rawDay)) {
    throw new Error("Valid dayOfWeek is required");
  }
  const day: DayOfWeekVal = normalizeEnum(rawDay, DAYS_OF_WEEK, "saturday");

  const startTime = String(input.startTime || "").trim();
  if (!/^\d{2}:\d{2}$/.test(startTime)) {
    throw new Error("startTime must be in HH:MM format");
  }

  const duration = Math.max(10, Math.min(300, Number(input.duration) || 45));
  const computedEnd = minutesToTime(timeToMinutes(startTime) + duration);
  const endTime =
    input.endTime && /^\d{2}:\d{2}$/.test(String(input.endTime).trim())
      ? String(input.endTime).trim()
      : computedEnd;

  const classType: ClassTypeVal = normalizeEnum(input.classType, CLASS_TYPES, "regular");
  const status: ClassStatusVal = normalizeEnum(input.status, CLASS_STATUSES, "scheduled");
  const studentAttendance: AttendanceVal = normalizeEnum(
    input.studentAttendance,
    ATTENDANCE_VALUES,
    "not-marked"
  );

  let meetLink: string | null = input.meetLink ? String(input.meetLink).trim() : null;
  if (meetLink && !/^https?:\/\//i.test(meetLink)) {
    meetLink = `https://${meetLink}`;
  }

  const now = new Date();
  const parsedStartedAt =
    input.startedAt && !isNaN(new Date(input.startedAt).getTime())
      ? new Date(input.startedAt)
      : status === "in-progress" || status === "completed" || status === "paused"
        ? now
        : null;

  const parsedEndedAt =
    input.endedAt && !isNaN(new Date(input.endedAt).getTime())
      ? new Date(input.endedAt)
      : status === "completed"
        ? now
        : null;

  const actualDuration =
    input.actualDuration !== undefined && input.actualDuration !== null && String(input.actualDuration) !== ""
      ? Math.max(0, Number(input.actualDuration))
      : status === "completed"
        ? duration
        : null;

  // Verify referenced docs exist in parallel
  const [teacherExists, studentExists, courseExists] = await Promise.all([
    TeacherModel.exists({ _id: input.teacherId }),
    StudentModel.exists({ _id: input.studentId }),
    CourseModel.exists({ _id: input.courseId }),
  ]);
  if (!teacherExists) throw new Error("Selected teacher not found");
  if (!studentExists) throw new Error("Selected student not found");
  if (!courseExists) throw new Error("Selected course not found");

  const created = await ClassSessionModel.create({
    teacher: new mongoose.Types.ObjectId(input.teacherId),
    student: new mongoose.Types.ObjectId(input.studentId),
    course: new mongoose.Types.ObjectId(input.courseId),
    dayOfWeek: day,
    startTime,
    endTime,
    duration,
    actualDuration,
    classType,
    status,
    studentAttendance,
    topic: String(input.topic || "").trim() || "Class Session",
    meetLink,
    notes: String(input.notes || "").trim(),
    startedAt: parsedStartedAt,
    endedAt: parsedEndedAt,
  });

  const populated = await ClassSessionModel.findById(created._id).populate(POPULATE_FIELDS).lean();
  return populated;
}

export async function updateAdminTeacherClass(id: string, patch: CreateOrUpdateClassInput) {
  if (!isValidObjectId(id)) throw new Error("Invalid class session ID");
  await dbConnect();

  const existing = await ClassSessionModel.findById(id).lean<{
    startTime: string;
    duration: number;
    status: string;
    startedAt?: Date | null;
    endedAt?: Date | null;
    actualDuration?: number | null;
  }>();
  if (!existing) throw new Error("Class session not found");

  const updates: Record<string, unknown> = {};

  if (patch.teacherId !== undefined) {
    if (!isValidObjectId(patch.teacherId)) throw new Error("Invalid teacher ID");
    const ok = await TeacherModel.exists({ _id: patch.teacherId });
    if (!ok) throw new Error("Selected teacher not found");
    updates.teacher = new mongoose.Types.ObjectId(patch.teacherId);
  }

  if (patch.studentId !== undefined) {
    if (!isValidObjectId(patch.studentId)) throw new Error("Invalid student ID");
    const ok = await StudentModel.exists({ _id: patch.studentId });
    if (!ok) throw new Error("Selected student not found");
    updates.student = new mongoose.Types.ObjectId(patch.studentId);
  }

  if (patch.courseId !== undefined) {
    if (!isValidObjectId(patch.courseId)) throw new Error("Invalid course ID");
    const ok = await CourseModel.exists({ _id: patch.courseId });
    if (!ok) throw new Error("Selected course not found");
    updates.course = new mongoose.Types.ObjectId(patch.courseId);
  }

  if (patch.dayOfWeek !== undefined) {
    const day = String(patch.dayOfWeek).trim().toLowerCase();
    if (!(DAYS_OF_WEEK as readonly string[]).includes(day)) throw new Error("Invalid dayOfWeek");
    updates.dayOfWeek = day;
  }

  const nextStart =
    patch.startTime !== undefined ? String(patch.startTime).trim() : existing.startTime;
  if (!/^\d{2}:\d{2}$/.test(nextStart)) {
    throw new Error("startTime must be in HH:MM format");
  }
  const nextDuration =
    patch.duration !== undefined
      ? Math.max(10, Math.min(300, Number(patch.duration) || 45))
      : existing.duration || 45;

  if (patch.startTime !== undefined) updates.startTime = nextStart;
  if (patch.duration !== undefined) updates.duration = nextDuration;

  if (patch.endTime !== undefined && /^\d{2}:\d{2}$/.test(String(patch.endTime).trim())) {
    updates.endTime = String(patch.endTime).trim();
  } else if (patch.startTime !== undefined || patch.duration !== undefined) {
    updates.endTime = minutesToTime(timeToMinutes(nextStart) + nextDuration);
  }

  if (patch.classType !== undefined) {
    const ct = String(patch.classType).trim().toLowerCase();
    if ((CLASS_TYPES as readonly string[]).includes(ct)) updates.classType = ct;
  }

  if (patch.studentAttendance !== undefined) {
    const att = String(patch.studentAttendance).trim().toLowerCase();
    if ((ATTENDANCE_VALUES as readonly string[]).includes(att)) updates.studentAttendance = att;
  }

  if (patch.topic !== undefined) {
    updates.topic = String(patch.topic).trim();
  }

  if (patch.notes !== undefined) {
    updates.notes = String(patch.notes).trim();
  }

  if (patch.meetLink !== undefined) {
    const raw = patch.meetLink ? String(patch.meetLink).trim() : "";
    if (!raw) {
      updates.meetLink = null;
    } else {
      updates.meetLink = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    }
  }

  if (patch.status !== undefined) {
    const st = String(patch.status).trim().toLowerCase();
    if (!(CLASS_STATUSES as readonly string[]).includes(st)) {
      throw new Error("Invalid status value");
    }
    updates.status = st;

    const now = new Date();
    if (st === "scheduled") {
      if (patch.startedAt === undefined) updates.startedAt = null;
      if (patch.endedAt === undefined) updates.endedAt = null;
      if (patch.actualDuration === undefined) updates.actualDuration = null;
    } else if (st === "in-progress") {
      if (!existing.startedAt && patch.startedAt === undefined) updates.startedAt = now;
      if (patch.endedAt === undefined) updates.endedAt = null;
    } else if (st === "completed") {
      const startRef = existing.startedAt || now;
      if (!existing.startedAt && patch.startedAt === undefined) updates.startedAt = startRef;
      if (!existing.endedAt && patch.endedAt === undefined) updates.endedAt = now;
      if (existing.actualDuration == null && patch.actualDuration === undefined) {
        updates.actualDuration = nextDuration;
      }
    }
  }

  if (patch.startedAt !== undefined) {
    updates.startedAt =
      patch.startedAt && !isNaN(new Date(patch.startedAt).getTime()) ? new Date(patch.startedAt) : null;
  }
  if (patch.endedAt !== undefined) {
    updates.endedAt =
      patch.endedAt && !isNaN(new Date(patch.endedAt).getTime()) ? new Date(patch.endedAt) : null;
  }
  if (patch.actualDuration !== undefined) {
    updates.actualDuration =
      patch.actualDuration === null || String(patch.actualDuration) === ""
        ? null
        : Math.max(0, Number(patch.actualDuration));
  }

  const updated = await ClassSessionModel.findByIdAndUpdate(
    id,
    { $set: updates },
    { returnDocument: "after" }
  )
    .populate(POPULATE_FIELDS)
    .lean();

  if (!updated) throw new Error("Class session not found");
  return updated;
}

export async function deleteAdminTeacherClass(id: string) {
  if (!isValidObjectId(id)) throw new Error("Invalid class session ID");
  await dbConnect();
  const deleted = await ClassSessionModel.findByIdAndDelete(id).lean<{
    _id: unknown;
    classId?: string;
    topic?: string;
    status?: string;
  }>();
  if (!deleted) throw new Error("Class session not found");
  return deleted;
}

export async function bulkDeleteAdminTeacherClasses(ids: string[]) {
  const validIds = ids
    .map((id) => String(id || "").trim())
    .filter((id) => mongoose.isValidObjectId(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  if (validIds.length === 0) throw new Error("No valid class IDs provided");
  await dbConnect();
  const res = await ClassSessionModel.deleteMany({ _id: { $in: validIds } });
  return { deletedCount: res.deletedCount || 0 };
}
