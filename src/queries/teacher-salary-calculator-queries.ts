// One month of a teacher's Salary Calculator, read from the database: the assigned students with their routine,
// the classes done with each, and what that adds up to. Used by the office (Teachers page, Salary Calculator tab +
// top filter-wise summary cards) and by the teacher's own dashboard ("Salary Earned"), so all show consistent numbers.
import mongoose from "mongoose";
import { dbConnect } from "@/service/mongo";
import { TeacherModel } from "@/model/teacher-model";
import { StudentModel } from "@/model/student-model";
import { ScheduleModel } from "@/model/schedule-model";
import { ClassSessionModel } from "@/model/class-model";
import { TeacherSalaryModel } from "@/model/teacherSalary-model";
import { ACADEMY_UTC_OFFSET_MINS, academyClock } from "@/lib/student-dashboard-shared";
import type { ScheduleTimes } from "@/lib/teacher-slot-shared";
import { isSalaryLocked, type SalaryLockInfo } from "@/lib/teacher-salary-lock";
import { evaluateTeacherStudentMonth, type AssignedPeriod } from "@/lib/teacher-assignment-periods";
import {
  MONTH_KEY,
  buildCalculatorStudents,
  calculatorTotals,
  roundMoney,
  salaryEarnedOf,
  salaryTypeOf,
  shiftMonth,
  type GeneratedSalary,
  type SalaryCalculatorData,
  type SalaryEarned,
} from "@/lib/teacher-salary-calculator";

interface TeacherHistoryEntry {
  teacher?: mongoose.Types.ObjectId | string | null;
  assignedAt?: Date | string | null;
  unassignedAt?: Date | string | null;
}

interface StudentWithHistoryRow {
  _id: mongoose.Types.ObjectId;
  teacherId?: mongoose.Types.ObjectId | null;
  studentId?: string;
  fullName?: string;
  status?: string;
  monthlyFee?: number;
  course?: { title?: string } | null;
  createdAt?: Date | string | null;
  admissionDate?: Date | string | null;
  classStartingDate?: Date | string | null;
  teacherHistory?: TeacherHistoryEntry[];
}

interface ScheduleRow extends ScheduleTimes {
  teacher?: mongoose.Types.ObjectId;
  student?: mongoose.Types.ObjectId;
  isActive?: boolean;
}

interface ClassCount {
  _id: mongoose.Types.ObjectId;
  done: number;
  absent: number;
}

/**
 * A class "held in the month": started in it, or (never stamped as started) created in it — the same as
 * `$ifNull: ["$startedAt", "$createdAt"]` in range, but written on the raw fields so the indexes
 * { teacher, status, startedAt } and { teacher, status, createdAt } narrow the scan to the month.
 */
export function heldInMonth(monthStart: Date, monthEnd: Date) {
  return {
    $or: [
      { startedAt: { $gte: monthStart, $lt: monthEnd } },
      { startedAt: null, createdAt: { $gte: monthStart, $lt: monthEnd } },
    ],
  };
}

/**
 * The calculator of `teacherId` for `month` ("2026-11", academy time). Null when there is no such teacher.
 * Includes students assigned to `teacherId` during `month` (both current and historical `teacherHistory` / completed classes).
 */
export async function readSalaryCalculator(
  teacherId: mongoose.Types.ObjectId,
  month: string
): Promise<SalaryCalculatorData | null> {
  await dbConnect();
  const teacher = await TeacherModel.findById(teacherId)
    .select("salary salaryType")
    .lean<{ salary?: number; salaryType?: string }>();
  if (!teacher) return null;

  const salaryType = salaryTypeOf(teacher.salaryType);
  const rate = Number(teacher.salary) || 0;
  const currentMonth = academyClock().monthKey;
  const isCurrentOrFutureMonth = month >= currentMonth;

  const [year, monthNo] = month.split("-").map(Number);
  const offsetMs = ACADEMY_UTC_OFFSET_MINS * 60_000;
  const monthStart = new Date(Date.UTC(year, monthNo - 1, 1) - offsetMs);
  const monthEnd = new Date(Date.UTC(year, monthNo, 1) - offsetMs);

  // First find completed classes for this teacher in `month` + candidate students (current or historical)
  const [classCounts, candidateStudents, salaryRecord] = await Promise.all([
    ClassSessionModel.aggregate<ClassCount>([
      { $match: { teacher: teacherId, status: "completed", ...heldInMonth(monthStart, monthEnd) } },
      {
        $group: {
          _id: "$student",
          done: { $sum: 1 },
          absent: { $sum: { $cond: [{ $eq: ["$studentAttendance", "absent"] }, 1, 0] } },
        },
      },
    ]),
    StudentModel.find({
      $or: [{ teacherId }, { "teacherHistory.teacher": teacherId }],
    })
      .select("studentId fullName status monthlyFee course teacherId createdAt admissionDate classStartingDate teacherHistory")
      .populate("course", "title")
      .sort({ fullName: 1 })
      .lean<StudentWithHistoryRow[]>(),
    TeacherSalaryModel.findOne({ teacher: teacherId, month })
      .select("calculatedAmount bonus deduction status paidAt")
      .lean<{
        calculatedAmount?: number;
        bonus?: number;
        deduction?: number;
        status?: string;
        paidAt?: Date | null;
      }>(),
  ]);

  const countOf = new Map(classCounts.filter((r) => r._id).map((row) => [String(row._id), row]));

  // Also fetch any student who had a completed class with this teacher in `month` but wasn't in `candidateStudents`
  const candidateIdSet = new Set(candidateStudents.map((s) => String(s._id)));
  const missingClassStudentIds = classCounts
    .map((r) => r._id)
    .filter((id) => id && !candidateIdSet.has(String(id)));

  const extraStudents =
    missingClassStudentIds.length > 0
      ? await StudentModel.find({ _id: { $in: missingClassStudentIds } })
          .select("studentId fullName status monthlyFee course teacherId createdAt admissionDate classStartingDate teacherHistory")
          .populate("course", "title")
          .lean<StudentWithHistoryRow[]>()
      : [];

  const allCandidates = [...candidateStudents, ...extraStudents];
  const tidStr = String(teacherId);

  const periodsOf = new Map<string, AssignedPeriod[]>();
  let substituteClasses = 0;
  const monthStudents = allCandidates.filter((s) => {
    const done = countOf.get(String(s._id))?.done ?? 0;
    const { activeInMonth, substitute, periods } = evaluateTeacherStudentMonth(s, tidStr, month, isCurrentOrFutureMonth, done > 0);
    if (activeInMonth) periodsOf.set(String(s._id), periods);
    if (substitute) substituteClasses += done;
    return activeInMonth;
  });

  const studentIds = monthStudents.map((s) => s._id);
  const schedules =
    studentIds.length > 0
      ? await ScheduleModel.find({ teacher: teacherId, student: { $in: studentIds } })
          .select("student isActive dayOfWeek weekly_days_list day_times startTime endTime duration")
          .sort({ isActive: 1, updatedAt: 1 })
          .lean<ScheduleRow[]>()
      : [];

  // Sorted with inactive first and active newest last, so active newest routine wins (with historical fallback)
  const scheduleOf = new Map<string, ScheduleRow>();
  schedules.forEach((schedule) => {
    if (schedule.student) scheduleOf.set(String(schedule.student), schedule);
  });

  const rows = buildCalculatorStudents(
    monthStudents.map((s) => ({
      _id: String(s._id),
      studentId: s.studentId || "",
      fullName: s.fullName || "",
      status: s.status || "active",
      courseTitle: s.course?.title || "",
      monthlyFee: Number(s.monthlyFee) || 0,
      schedule: scheduleOf.get(String(s._id)) ?? null,
      doneClasses: countOf.get(String(s._id))?.done ?? 0,
      absentClasses: countOf.get(String(s._id))?.absent ?? 0,
      periods: periodsOf.get(String(s._id)),
    })),
    salaryType,
    rate,
    month
  );

  const generated: GeneratedSalary | null = salaryRecord
    ? {
        calculatedAmount: Number(salaryRecord.calculatedAmount) || 0,
        bonus: Number(salaryRecord.bonus) || 0,
        deduction: Number(salaryRecord.deduction) || 0,
        status: salaryRecord.status === "paid" ? "paid" : "pending",
        paidAt: salaryRecord.paidAt ? new Date(salaryRecord.paidAt).toISOString() : null,
      }
    : null;

  return {
    month,
    currentMonth,
    salaryType,
    rate,
    students: rows,
    totals: calculatorTotals(rows, salaryType, rate),
    substituteClasses,
    generated,
  };
}

/** The month's class and salary cards of the teacher's own dashboard, all from one calculator so they always agree */
export interface TeacherDashboardMonth {
  salaryEarned: SalaryEarned;
  /** Students who were with the teacher in the month, the ones who have left since included */
  studentsInMonth: number;
  /** Routine classes of the month, on the days each student was with the teacher */
  classesTotal: number;
  /** Every class completed in the month, extra and substitute classes included */
  classesDone: number;
  /** Routine classes still to do, student by student: an extra class with one never makes up for another's */
  classesRemaining: number;
  /** Of `classesDone`, the ones outside the routine (extra, substitute, or a student with no routine) */
  classesExtra: number;
}

/**
 * The dashboard's month: what the classes done have earned so far, and the month's class counts. `monthFilter` is the
 * dashboard's own switch ("current" or "previous"). Null when there is no such teacher.
 */
export async function readTeacherDashboardMonth(teacherId: string, monthFilter: string): Promise<TeacherDashboardMonth | null> {
  if (!mongoose.isValidObjectId(teacherId)) return null;
  const current = academyClock().monthKey;
  const data = await readSalaryCalculator(
    new mongoose.Types.ObjectId(teacherId),
    monthFilter === "previous" ? shiftMonth(current, -1) : current
  );
  if (!data) return null;
  const classesDone = data.totals.doneClasses + data.substituteClasses;
  return {
    salaryEarned: salaryEarnedOf(data),
    studentsInMonth: data.totals.students,
    classesTotal: data.totals.totalClasses,
    classesDone,
    classesRemaining: data.totals.remainingClasses,
    classesExtra: classesDone - data.totals.countedClasses,
  };
}

export type TeacherSummaryScope = "month-active" | "month-assigned";

export interface FilteredTeachersSalarySummary {
  month: string;
  currentMonth: string;
  scope: TeacherSummaryScope;
  teachersCount: number;
  teachersWithStudents: number;
  totalStudents: number;
  activeStudents: number;
  totalMonthlyFee: number;
  activeMonthlyFee: number;
  /** Students whose first assignment to one of these teachers falls within `month` (a return to the same teacher is not new) */
  monthlyAssignedStudents: number;
  monthlyAssignedFee: number;
  /** Total active roster count & fee during `month` (including historical `teacherHistory` assignments) */
  monthActiveStudents: number;
  monthActiveFee: number;
  earnedSoFar: number;
  fullMonthSalary: number;
  countedClasses: number;
  doneClasses: number;
  totalClasses: number;
  remainingClasses: number;
  unscheduledStudents: number;
  /** Classes done with students who were another teacher's that month (substitute classes): not in the totals above */
  substituteClasses: number;
  progressPct: number | null;
  earnedPct: number | null;
}

/** One teacher's figures for the month, in the summary's scope */
export interface TeacherMonthFigures {
  /** Students the teacher had in the month (in the "new students" scope: the ones newly assigned) */
  students: number;
  monthlyFee: number;
  earnedSalary: number;
  fullSalary: number;
  countedClasses: number;
  totalClasses: number;
}

interface BatchTeacherDoc {
  _id: mongoose.Types.ObjectId;
  salary?: number;
  salaryType?: string;
}

interface BatchClassCount {
  _id: {
    teacher: mongoose.Types.ObjectId;
    student: mongoose.Types.ObjectId;
  };
  done: number;
  absent: number;
}

/**
 * Computes filter-wise & month-wise Total Monthly Fee, Monthly Assigned Students, Earned So Far,
 * Full Month Salary, and Classes Done across EVERY teacher matched by `teacherQuery` in a single
 * batched DB pass (no N+1 queries).
 *
 * Respects `month` ("2026-10", "2026-11", etc.) via `teacherHistory` + `ClassSession` records so
 * past months accurately count students assigned during that month (including students later unassigned
 * or reassigned) as well as students newly assigned in that month (`scope = "month-assigned"`).
 * A fixed (monthly) salary is not tied to any student, so it is left out of the "month-assigned" scope.
 */
export async function readFilteredTeachersSalarySummary(
  teacherQuery: Record<string, unknown>,
  rawMonth?: string,
  rawScope?: string
): Promise<{
  summary: FilteredTeachersSalarySummary;
  byTeacher: Record<string, TeacherMonthFigures>;
}> {
  await dbConnect();
  const currentMonth = academyClock().monthKey;
  const month = rawMonth && MONTH_KEY.test(String(rawMonth).trim()) ? String(rawMonth).trim() : currentMonth;
  const scope: TeacherSummaryScope = rawScope === "month-assigned" ? "month-assigned" : "month-active";
  const isCurrentOrFutureMonth = month >= currentMonth;

  const matchedTeachers = await TeacherModel.find(teacherQuery)
    .select("_id salary salaryType")
    .lean<BatchTeacherDoc[]>();

  if (matchedTeachers.length === 0) {
    return {
      summary: {
        month,
        currentMonth,
        scope,
        teachersCount: 0,
        teachersWithStudents: 0,
        totalStudents: 0,
        activeStudents: 0,
        totalMonthlyFee: 0,
        activeMonthlyFee: 0,
        monthlyAssignedStudents: 0,
        monthlyAssignedFee: 0,
        monthActiveStudents: 0,
        monthActiveFee: 0,
        earnedSoFar: 0,
        fullMonthSalary: 0,
        countedClasses: 0,
        doneClasses: 0,
        totalClasses: 0,
        remainingClasses: 0,
        unscheduledStudents: 0,
        substituteClasses: 0,
        progressPct: null,
        earnedPct: null,
      },
      byTeacher: {},
    };
  }

  const teacherIds = matchedTeachers.map((t) => t._id);
  const teacherIdSet = new Set(teacherIds.map((id) => String(id)));

  const [year, monthNo] = month.split("-").map(Number);
  const offsetMs = ACADEMY_UTC_OFFSET_MINS * 60_000;
  const monthStart = new Date(Date.UTC(year, monthNo - 1, 1) - offsetMs);
  const monthEnd = new Date(Date.UTC(year, monthNo, 1) - offsetMs);

  // Fetch completed classes for matched teachers in `month` + all current OR historically assigned students in parallel
  const [classCounts, candidateStudents] = await Promise.all([
    ClassSessionModel.aggregate<BatchClassCount>([
      {
        $match: {
          teacher: { $in: teacherIds },
          status: "completed",
          ...heldInMonth(monthStart, monthEnd),
        },
      },
      {
        $group: {
          _id: { teacher: "$teacher", student: "$student" },
          done: { $sum: 1 },
          absent: { $sum: { $cond: [{ $eq: ["$studentAttendance", "absent"] }, 1, 0] } },
        },
      },
    ]),
    StudentModel.find({
      $or: [
        { teacherId: { $in: teacherIds } },
        { "teacherHistory.teacher": { $in: teacherIds } },
      ],
    })
      .select("_id teacherId studentId fullName status monthlyFee createdAt admissionDate classStartingDate teacherHistory")
      .lean<StudentWithHistoryRow[]>(),
  ]);

  const classCountMap = new Map<string, { done: number; absent: number }>();
  const classTeacherIdsByStudent = new Map<string, Set<string>>();
  for (const row of classCounts) {
    if (row._id?.teacher && row._id?.student) {
      const tid = String(row._id.teacher);
      const sid = String(row._id.student);
      classCountMap.set(`${tid}:${sid}`, { done: row.done, absent: row.absent });
      const set = classTeacherIdsByStudent.get(sid);
      if (set) set.add(tid);
      else classTeacherIdsByStudent.set(sid, new Set([tid]));
    }
  }

  // Include any student who had a completed class in `month` with a matched teacher even if not in `candidateStudents`
  const candidateIdSet = new Set(candidateStudents.map((s) => String(s._id)));
  const missingStudentIds: mongoose.Types.ObjectId[] = [];
  for (const row of classCounts) {
    const sid = row._id?.student ? String(row._id.student) : "";
    if (sid && !candidateIdSet.has(sid)) {
      candidateIdSet.add(sid);
      missingStudentIds.push(row._id.student);
    }
  }

  const extraStudents =
    missingStudentIds.length > 0
      ? await StudentModel.find({ _id: { $in: missingStudentIds } })
          .select("_id teacherId studentId fullName status monthlyFee createdAt admissionDate classStartingDate teacherHistory")
          .lean<StudentWithHistoryRow[]>()
      : [];

  const allStudents = [...candidateStudents, ...extraStudents];

  // Determine `(teacher, student)` memberships for `month-active` and `month-assigned`
  const selectedStudentsByTeacher = new Map<string, StudentWithHistoryRow[]>();
  const periodsOfPair = new Map<string, AssignedPeriod[]>();
  const uniqueActiveStudentsMap = new Map<string, StudentWithHistoryRow>();
  const uniqueMonthlyAssignedMap = new Map<string, StudentWithHistoryRow>();
  const uniqueSelectedStudentsMap = new Map<string, StudentWithHistoryRow>();
  let substituteClasses = 0;

  for (const s of allStudents) {
    const sid = String(s._id);
    // Collect candidate teacher IDs connected to this student
    const connectedTeacherIds = new Set<string>();
    if (s.teacherId && teacherIdSet.has(String(s.teacherId))) {
      connectedTeacherIds.add(String(s.teacherId));
    }
    if (Array.isArray(s.teacherHistory)) {
      for (const h of s.teacherHistory) {
        if (h?.teacher && teacherIdSet.has(String(h.teacher))) {
          connectedTeacherIds.add(String(h.teacher));
        }
      }
    }
    const classTeachers = classTeacherIdsByStudent.get(sid);
    if (classTeachers) {
      for (const tid of classTeachers) {
        if (teacherIdSet.has(tid)) connectedTeacherIds.add(tid);
      }
    }

    for (const tid of connectedTeacherIds) {
      const done = classCountMap.get(`${tid}:${sid}`)?.done ?? 0;
      const { activeInMonth, newlyAssignedInMonth, substitute, periods } = evaluateTeacherStudentMonth(
        s,
        tid,
        month,
        isCurrentOrFutureMonth,
        done > 0
      );
      if (substitute) substituteClasses += done;

      if (activeInMonth) {
        uniqueActiveStudentsMap.set(sid, s);
      }
      // A new student must also have been the teacher's in the month (not assigned and gone the same day)
      const newInMonth = newlyAssignedInMonth && activeInMonth;
      if (newInMonth) {
        uniqueMonthlyAssignedMap.set(sid, s);
      }

      const includeInSelectedScope = scope === "month-assigned" ? newInMonth : activeInMonth;
      if (includeInSelectedScope) {
        periodsOfPair.set(`${tid}:${sid}`, periods);
        uniqueSelectedStudentsMap.set(sid, s);
        const list = selectedStudentsByTeacher.get(tid);
        if (list) list.push(s);
        else selectedStudentsByTeacher.set(tid, [s]);
      }
    }
  }

  // Fetch schedules for all selected students in one query (inactive first, active newest last)
  const selectedStudentObjectIds = Array.from(uniqueSelectedStudentsMap.values()).map((s) => s._id);
  const schedules =
    selectedStudentObjectIds.length > 0
      ? await ScheduleModel.find({
          teacher: { $in: teacherIds },
          student: { $in: selectedStudentObjectIds },
        })
          .select("teacher student isActive dayOfWeek weekly_days_list day_times startTime endTime duration")
          .sort({ isActive: 1, updatedAt: 1 })
          .lean<ScheduleRow[]>()
      : [];

  const scheduleMap = new Map<string, ScheduleRow>();
  for (const sch of schedules) {
    if (sch.teacher && sch.student) {
      scheduleMap.set(`${String(sch.teacher)}:${String(sch.student)}`, sch);
    }
  }

  // Unique student fee totals (deduplicated by student _id so reassigned mid-month students aren't double-counted in fee totals)
  let totalMonthlyFee = 0;
  let activeStudents = 0;
  let activeMonthlyFee = 0;
  for (const s of uniqueSelectedStudentsMap.values()) {
    const fee = Number(s.monthlyFee) || 0;
    totalMonthlyFee += fee;
    if ((s.status || "active") === "active") {
      activeStudents++;
      activeMonthlyFee += fee;
    }
  }

  let monthActiveFee = 0;
  for (const s of uniqueActiveStudentsMap.values()) {
    monthActiveFee += Number(s.monthlyFee) || 0;
  }

  let monthlyAssignedFee = 0;
  for (const s of uniqueMonthlyAssignedMap.values()) {
    monthlyAssignedFee += Number(s.monthlyFee) || 0;
  }

  let teachersWithStudents = 0;
  let earnedSoFar = 0;
  let fullMonthSalary = 0;
  let countedClasses = 0;
  let doneClasses = 0;
  let totalClasses = 0;
  let remainingClasses = 0;
  let unscheduledStudents = 0;

  const byTeacher: Record<string, TeacherMonthFigures> = {};

  for (const t of matchedTeachers) {
    const tid = String(t._id);
    const tStudents = selectedStudentsByTeacher.get(tid) || [];
    if (tStudents.length > 0) teachersWithStudents++;

    const sType = salaryTypeOf(t.salaryType);
    const rate = Number(t.salary) || 0;

    const calcRows = buildCalculatorStudents(
      tStudents.map((st) => {
        const sid = String(st._id);
        const pairKey = `${tid}:${sid}`;
        const cc = classCountMap.get(pairKey);
        return {
          _id: sid,
          studentId: st.studentId || "",
          fullName: st.fullName || "",
          status: st.status || "active",
          courseTitle: "",
          monthlyFee: Number(st.monthlyFee) || 0,
          schedule: scheduleMap.get(pairKey) ?? null,
          doneClasses: cc?.done ?? 0,
          absentClasses: cc?.absent ?? 0,
          periods: periodsOfPair.get(pairKey),
        };
      }),
      sType,
      rate,
      month
    );

    const totals = calculatorTotals(calcRows, sType, rate);
    // The "new students" scope counts what new students bring; a fixed salary covers all the teacher's students together,
    // so it adds nothing there
    const salaryInScope = scope === "month-active" || sType !== "monthly";
    const fullSalary = salaryInScope ? totals.fullSalary : 0;
    const earnedSalary = salaryInScope ? totals.earnedSalary : 0;
    byTeacher[tid] = {
      students: totals.students,
      monthlyFee: totals.monthlyFee,
      earnedSalary,
      fullSalary,
      countedClasses: totals.countedClasses,
      totalClasses: totals.totalClasses,
    };

    earnedSoFar += earnedSalary;
    fullMonthSalary += fullSalary;
    countedClasses += totals.countedClasses;
    doneClasses += totals.doneClasses;
    totalClasses += totals.totalClasses;
    remainingClasses += totals.remainingClasses;
    unscheduledStudents += totals.unscheduled;
  }

  totalMonthlyFee = roundMoney(totalMonthlyFee);
  activeMonthlyFee = roundMoney(activeMonthlyFee);
  monthActiveFee = roundMoney(monthActiveFee);
  monthlyAssignedFee = roundMoney(monthlyAssignedFee);
  earnedSoFar = roundMoney(earnedSoFar);
  fullMonthSalary = roundMoney(fullMonthSalary);

  return {
    summary: {
      month,
      currentMonth,
      scope,
      teachersCount: matchedTeachers.length,
      teachersWithStudents,
      totalStudents: uniqueSelectedStudentsMap.size,
      activeStudents,
      totalMonthlyFee,
      activeMonthlyFee,
      monthlyAssignedStudents: uniqueMonthlyAssignedMap.size,
      monthlyAssignedFee,
      monthActiveStudents: uniqueActiveStudentsMap.size,
      monthActiveFee,
      earnedSoFar,
      fullMonthSalary,
      countedClasses,
      doneClasses,
      totalClasses,
      remainingClasses,
      unscheduledStudents,
      substituteClasses,
      // Class percentage: done ÷ routine classes on each student's days with the teacher
      progressPct: totalClasses > 0 ? Math.round((countedClasses / totalClasses) * 100) : null,
      earnedPct: fullMonthSalary > 0 ? Math.round((earnedSoFar / fullMonthSalary) * 100) : null,
    },
    byTeacher,
  };
}

/**
 * The class percentage and lock state of every salary record the teacher has, by month. A month's percentage is the
 * calculator's progress for that month, so it matches the Salary Calculator and the dashboard. Only pending
 * records are worked out (paid ones can never lock).
 */
export async function readTeacherSalaryLocks(
  teacherId: string,
  { lockableOnly = false }: { lockableOnly?: boolean } = {}
): Promise<Record<string, SalaryLockInfo>> {
  if (!mongoose.isValidObjectId(teacherId)) return {};
  await dbConnect();
  const tid = new mongoose.Types.ObjectId(teacherId);
  const currentMonth = academyClock().monthKey;

  const records = await TeacherSalaryModel.find({ teacher: tid })
    .select("month status lockReleased")
    .lean<{ month: string; status?: string; lockReleased?: boolean }[]>();

  const entries = await Promise.all(
    records.map(async (record): Promise<[string, SalaryLockInfo]> => {
      let classPercentage: number | null = null;
      // `lockableOnly` (the header banner on every teacher page): skip months that can never lock — the running
      // month and released ones — so the banner costs nothing for a teacher without a finished pending month
      const canLock = record.month < currentMonth && !record.lockReleased;
      if (record.status !== "paid" && MONTH_KEY.test(record.month) && (!lockableOnly || canLock)) {
        classPercentage = (await readSalaryCalculator(tid, record.month))?.totals.progress ?? null;
      }
      return [
        record.month,
        {
          month: record.month,
          classPercentage,
          locked: isSalaryLocked({ ...record, currentMonth, classPercentage }),
        },
      ];
    })
  );
  return Object.fromEntries(entries);
}
