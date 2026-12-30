import { dbConnect } from "@/service/mongo";
import { UserModel } from "@/model/user-model";
import { UserAttendanceModel } from "@/model/user-attendance-model";
import { UserLeaveModel } from "@/model/user-leave-model";
import { classifyMonth, countingRules, isWeeklyOff, leaveDaysPerEntry, monthDays } from "@/lib/attendance-calendar";
import {
  LEAVE_TYPES,
  type AttendanceRow,
  type EmployeeCardData,
  type EmployeeMonthData,
  type HrViewer,
  type LeaveEntry,
  type LeaveType,
  type MonthDay,
} from "@/lib/attendance-config";
import { RECORD_FIELDS, createdDayOf, loadActiveDays, toPerson, toRow } from "@/queries/attendance-queries";
import { isoDate, text } from "@/queries/employee-queries";

// What the person's card needs. Never the password, permissions, phone, email or the live location snapshot.
const CARD_FIELDS = "fullName role avatar employeeId designation department bloodGroup isActive createdAt";

export interface EmployeeMonthRequest {
  userId: string;
  /** "YYYY-MM", already read by parseSummaryQuery (never later than this month) */
  month: string;
  /** The Dhaka day it is now */
  today: string;
  viewer: HrViewer;
  /** The signed-in person is the one shown and is not an admin: nobody edits their own record */
  selfLocked: boolean;
}

const asLeaveType = (value: unknown): LeaveType => LEAVE_TYPES.find((type) => type === value) ?? "casual";

/**
 * One person's whole month for the modal: every day with what it is (from classifyMonth, the same rules as the
 * Employees table), their records, and their leave entries. Null when there is no such account.
 */
export async function loadEmployeeMonth(request: EmployeeMonthRequest): Promise<EmployeeMonthData | null> {
  await dbConnect();
  const { userId, month, today, viewer, selfLocked } = request;
  const dates = monthDays(month);
  // Leave reasons are only for people who may change leave
  const mayChange = viewer.canUpdate || viewer.canCreate || viewer.canDelete;

  const [user, records, leaves, activeDays] = await Promise.all([
    UserModel.findById(userId).select(CARD_FIELDS).lean<Record<string, unknown> | null>(),
    UserAttendanceModel.find({ user: userId, month }).select(RECORD_FIELDS).sort({ dateString: 1, "checkIn.time": 1, _id: 1 }).lean(),
    UserLeaveModel.find({ user: userId, fromDate: { $lte: dates[dates.length - 1] }, toDate: { $gte: dates[0] } })
      .select("fromDate toDate leaveType reason createdByName updatedAt")
      .sort({ fromDate: 1, _id: 1 })
      .lean(),
    loadActiveDays(month),
  ]);
  if (!user) return null;

  const person = toPerson(user);
  const people = new Map([[userId, person]]);
  // A day has one record. The live index does not forbid two, so the earliest is the one shown.
  const rowByDay = new Map<string, AttendanceRow>();
  for (const doc of records as Record<string, unknown>[]) {
    const row = toRow({ ...doc, user: userId }, people, today);
    if (!rowByDay.has(row.dateString)) rowByDay.set(row.dateString, row);
  }

  const ranges = (leaves as Record<string, unknown>[]).map((doc) => ({ fromDate: text(doc.fromDate), toDate: text(doc.toDate) }));
  const classified = classifyMonth({
    month,
    today,
    isActive: person.isActive,
    createdDay: createdDayOf(user.createdAt),
    recordDays: new Set(rowByDay.keys()),
    leaves: ranges,
    activeDays,
  });

  const days: MonthDay[] = classified.days.map((day) => {
    const index = !isWeeklyOff(day.date) ? ranges.findIndex((range) => range.fromDate <= day.date && day.date <= range.toDate) : -1;
    const entry = index >= 0 ? (leaves as Record<string, unknown>[])[index] : null;
    return {
      date: day.date,
      weekday: day.weekday,
      kind: day.kind,
      counted: day.counted,
      notCountedWhy: day.notCountedWhy,
      record: rowByDay.get(day.date) ?? null,
      leave: entry ? { _id: String(entry._id), leaveType: asLeaveType(entry.leaveType) } : null,
    };
  });

  const perEntry = leaveDaysPerEntry(classified.days, ranges);
  const leaveEntries: LeaveEntry[] = (leaves as Record<string, unknown>[]).map((doc, index) => ({
    _id: String(doc._id),
    fromDate: text(doc.fromDate),
    toDate: text(doc.toDate),
    leaveType: asLeaveType(doc.leaveType),
    reason: mayChange ? text(doc.reason) : null,
    daysInMonth: perEntry[index],
    createdByName: text(doc.createdByName),
    version: isoDate(doc.updatedAt) ?? "",
  }));

  const shown = [...rowByDay.values()];
  const employee: EmployeeCardData = {
    _id: person._id,
    fullName: person.fullName,
    role: person.role,
    avatar: person.avatar,
    employeeId: person.employeeId,
    designation: person.designation,
    // Blood group and department are part of the ID card, so they need the employee list's Read right
    department: viewer.canSeeCard ? text(user.department) : null,
    bloodGroup: viewer.canSeeCard ? text(user.bloodGroup) : null,
    isActive: person.isActive,
  };

  return {
    employee,
    month,
    rules: countingRules(month, today, activeDays),
    counts: classified.counts,
    minutes: shown.filter((row) => row.state === "completed").reduce((sum, row) => sum + row.workingMinutes, 0),
    noCheckout: shown.filter((row) => row.state === "missing-checkout").length,
    days,
    leaves: leaveEntries,
    viewer,
    selfLocked,
  };
}
