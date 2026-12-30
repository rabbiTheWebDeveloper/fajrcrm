import { Types } from "mongoose";
import { dbConnect } from "@/service/mongo";
import { UserModel } from "@/model/user-model";
import { UserAttendanceModel } from "@/model/user-attendance-model";
import { UserLeaveModel } from "@/model/user-leave-model";
import { buildEmployeeSearchFilter, isoDate, NAME_COLLATION, text, typedText } from "@/queries/employee-queries";
import { classifyMonth, countingRules, monthDays, type LeaveRange } from "@/lib/attendance-calendar";
import {
  ATTENDANCE_MAX_PAGE_SIZE,
  ATTENDANCE_PAGE_SIZE,
  ATTENDANCE_STATE_FILTERS,
  REPORT_MAX_EMPLOYEES,
  REPORT_MAX_RECORDS,
  dhakaClock,
  dhakaDate,
  isDateString,
  isMonth,
  stateOf,
  type AttendanceEmployee,
  type AttendanceEvent,
  type AttendanceListData,
  type AttendanceOverview,
  type AttendanceRow,
  type AttendanceSource,
  type AttendanceStateFilter,
  type CountingRules,
  type DailyReportData,
  type EmployeeAttendanceRow,
  type EmployeeReportData,
  type EmployeeSummaryData,
} from "@/lib/attendance-config";
import { EMPLOYEE_MAX_PAGE_SIZE, EMPLOYEE_PAGE_SIZE, EMPLOYEE_ROLE_MAX, EMPLOYEE_SEARCH_MAX, type RoleCount } from "@/lib/hr-config";

const OBJECT_ID = /^[a-f0-9]{24}$/i;

// Admins and super admins are not on the attendance list. Roles are free text, so the match ignores case.
const ADMIN_ROLE = /^(super[-_ ]?)?admin$/i;
const NOT_ADMIN = { role: { $not: ADMIN_ROLE } };
const loadAdminIds = (): Promise<Types.ObjectId[]> => UserModel.distinct("_id", { role: ADMIN_ROLE });

export interface AttendanceQuery {
  /** "YYYY-MM" */
  month: string;
  /** One day of that month, or "" for the whole month */
  date: string;
  /** One person, or "" for everyone */
  userId: string;
  search: string;
  role: string;
  state: AttendanceStateFilter;
  page: number;
  limit: number;
  /** The Dhaka day the request was made, which decides what counts as "not checked out yet" */
  today: string;
}

export interface SummaryQuery {
  month: string;
  search: string;
  role: string;
  page: number;
  limit: number;
  today: string;
}

const pageNumber = (value: string | null) => Math.min(100_000, Math.max(1, parseInt(value ?? "1", 10) || 1));
const pageSize = (value: string | null, fallback: number, max: number) => Math.max(1, Math.min(max, parseInt(value ?? String(fallback), 10) || fallback));

function parseCommon(params: URLSearchParams, now: Date) {
  const today = dhakaDate(now);
  const requested = params.get("month");
  const role = typedText(params.get("role"), EMPLOYEE_ROLE_MAX);
  return {
    today,
    // Nothing exists in the future, so a later month is read as this one (the page never offers it)
    month: isMonth(requested) && requested <= today.slice(0, 7) ? requested : today.slice(0, 7),
    search: typedText(params.get("search"), EMPLOYEE_SEARCH_MAX),
    role: role === "all" ? "" : role,
    page: pageNumber(params.get("page")),
  };
}

/** Reads the daily-list parameters and keeps every one of them inside safe bounds. */
export function parseAttendanceQuery(params: URLSearchParams, now: Date = new Date()): AttendanceQuery {
  const common = parseCommon(params, now);
  const date = params.get("date") ?? "";
  const userId = params.get("userId") ?? "";
  const state = params.get("state");
  return {
    ...common,
    date: isDateString(date) && date.startsWith(`${common.month}-`) ? date : "",
    userId: OBJECT_ID.test(userId) ? userId : "",
    state: ATTENDANCE_STATE_FILTERS.includes(state as AttendanceStateFilter) ? (state as AttendanceStateFilter) : "all",
    limit: pageSize(params.get("limit"), ATTENDANCE_PAGE_SIZE, ATTENDANCE_MAX_PAGE_SIZE),
  };
}

export function parseSummaryQuery(params: URLSearchParams, now: Date = new Date()): SummaryQuery {
  return { ...parseCommon(params, now), limit: pageSize(params.get("limit"), EMPLOYEE_PAGE_SIZE, EMPLOYEE_MAX_PAGE_SIZE) };
}

/** The people a search, a role or a chosen person narrows the list to, or null when it is not narrowed by person. */
async function resolveUserIds(query: AttendanceQuery): Promise<Types.ObjectId[] | null> {
  const narrowed = query.search !== "" || query.role !== "";
  if (!narrowed && !query.userId) return null;
  if (!narrowed) return [new Types.ObjectId(query.userId)];
  const ids: Types.ObjectId[] = await UserModel.distinct("_id", { $and: [buildEmployeeSearchFilter(query.search, query.role), NOT_ADMIN] });
  return query.userId ? ids.filter((id) => String(id) === query.userId) : ids;
}

export function buildRecordFilter(query: AttendanceQuery, userIds: Types.ObjectId[] | null, adminIds: Types.ObjectId[]): Record<string, unknown> {
  const clauses: Record<string, unknown>[] = [{ month: query.month }, { user: { $nin: adminIds } }];
  if (query.date) clauses.push({ dateString: query.date });
  if (query.state === "completed") clauses.push({ status: "completed" });
  if (query.state === "working") clauses.push({ status: "checked-in", dateString: { $gte: query.today } });
  if (query.state === "missing-checkout") clauses.push({ status: "checked-in", dateString: { $lt: query.today } });
  if (userIds) clauses.push({ user: { $in: userIds } });
  return { $and: clauses };
}

/** The record filter for the daily log and the PDF, with admins left out. */
async function recordFilterFor(query: AttendanceQuery): Promise<Record<string, unknown>> {
  const [userIds, adminIds] = await Promise.all([resolveUserIds(query), loadAdminIds()]);
  return buildRecordFilter(query, userIds, adminIds);
}

// Only these parts of an event are read from the database: never the coordinate fields or the IP address
const EVENT_PARTS = ["time", "timeString", "address", "area", "mapUrl", "accuracy"];
// Who changed a record and when, and the record's version for the next edit
const HR_MARKS = "createdByHr editedByName editedAt editReason updatedAt";
export const RECORD_FIELDS = ["user", "dateString", "workingMinutes", "status", "notes", HR_MARKS, ...["checkIn", "checkOut"].flatMap((event) => EVENT_PARTS.map((part) => `${event}.${part}`))].join(" ");
// The PDF prints times and hours only, so it leaves out places, map links and notes
const REPORT_FIELDS = `user dateString workingMinutes status ${HR_MARKS} checkIn.time checkIn.timeString checkOut.time checkOut.timeString`;
const PERSON_FIELDS = "fullName role avatar employeeId designation isActive";
// createdAt decides on which day a new account starts to count; it is not sent to the browser
const PERSON_FIELDS_WITH_CREATED = `${PERSON_FIELDS} createdAt`;

function toEvent(raw: Record<string, unknown> | undefined): AttendanceEvent | null {
  const time = isoDate(raw?.time);
  if (!raw || !time) return null;
  const mapUrl = text(raw.mapUrl);
  return {
    time,
    timeString: text(raw.timeString) || dhakaClock(new Date(time)),
    address: text(raw.address),
    area: text(raw.area),
    // Only ever a link the browser may open
    mapUrl: mapUrl.startsWith("https://") ? mapUrl : "",
    accuracy: typeof raw.accuracy === "number" ? raw.accuracy : null,
  };
}

export function toPerson(doc: Record<string, unknown>): AttendanceEmployee {
  return {
    _id: String(doc._id),
    fullName: text(doc.fullName),
    role: text(doc.role),
    avatar: text(doc.avatar),
    employeeId: text(doc.employeeId),
    designation: text(doc.designation),
    isActive: doc.isActive !== false,
  };
}

export async function loadPeople(ids: unknown[]): Promise<Map<string, AttendanceEmployee>> {
  const unique = [...new Set(ids.map(String))];
  if (unique.length === 0) return new Map();
  const docs = await UserModel.find({ _id: { $in: unique } }).select(PERSON_FIELDS).lean();
  return new Map(docs.map((doc: Record<string, unknown>) => [String(doc._id), toPerson(doc)]));
}

/** A stored attendance document as the browser gets it: no coordinates or IP, and who changed it and when. */
export function toRow(doc: Record<string, unknown>, people: Map<string, AttendanceEmployee>, today: string): AttendanceRow {
  const dateString = text(doc.dateString);
  const editedAt = isoDate(doc.editedAt);
  const source: AttendanceSource = doc.createdByHr === true ? "hr-added" : editedAt ? "hr-edited" : "employee";
  return {
    _id: String(doc._id),
    dateString,
    checkIn: toEvent(doc.checkIn as Record<string, unknown> | undefined),
    checkOut: toEvent(doc.checkOut as Record<string, unknown> | undefined),
    workingMinutes: typeof doc.workingMinutes === "number" ? doc.workingMinutes : 0,
    state: stateOf(text(doc.status), dateString, today),
    notes: text(doc.notes),
    employee: people.get(String(doc.user)) ?? null,
    source,
    editedByName: text(doc.editedByName),
    editedAt,
    editReason: text(doc.editReason),
    version: isoDate(doc.updatedAt) ?? "",
  };
}

/** The days of a month on which anyone recorded their own attendance. Days HR added do not count: they must not make a quiet day count for everyone. */
export async function loadActiveDays(month: string): Promise<Set<string>> {
  const days: string[] = await UserAttendanceModel.distinct("dateString", { month, createdByHr: { $ne: true } });
  return new Set(days);
}

/** The Dhaka day an account was created, or null when it has no creation time. */
export const createdDayOf = (value: unknown) => {
  const iso = isoDate(value);
  return iso ? dhakaDate(new Date(iso)) : null;
};

/** The leave ranges of some people that touch a month, in date order, by person. */
export async function loadLeaveRanges(userIds: unknown[], month: string): Promise<Map<string, LeaveRange[]>> {
  const byUser = new Map<string, LeaveRange[]>();
  if (userIds.length === 0) return byUser;
  const days = monthDays(month);
  const docs = await UserLeaveModel.find({ user: { $in: userIds }, fromDate: { $lte: days[days.length - 1] }, toDate: { $gte: days[0] } })
    .select("user fromDate toDate")
    .sort({ fromDate: 1, _id: 1 })
    .lean();
  for (const doc of docs as Record<string, unknown>[]) {
    const key = String(doc.user);
    byUser.set(key, [...(byUser.get(key) ?? []), { fromDate: text(doc.fromDate), toDate: text(doc.toDate) }]);
  }
  return byUser;
}

/** Headcount and role choices of the people on the list: admins and super admins left out. */
async function loadStaffOverview(): Promise<{ active: number; roles: RoleCount[] }> {
  const [facet] = await UserModel.aggregate([
    { $match: NOT_ADMIN },
    {
      $facet: {
        active: [{ $match: { isActive: { $ne: false } } }, { $count: "count" }],
        roles: [{ $group: { _id: "$role", count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }],
      },
    },
  ]);
  return {
    active: facet?.active?.[0]?.count ?? 0,
    roles: (facet?.roles ?? []).map((entry: { _id: unknown; count: number }) => ({ role: text(entry._id), count: entry.count })),
  };
}

/** The tiles above the lists: today, and the month on screen. Not narrowed by any filter. */
async function loadOverview(month: string, today: string, activeDays: Promise<Set<string>>): Promise<AttendanceOverview> {
  const adminIds = await loadAdminIds();
  const [people, monthStats, todayStats, active] = await Promise.all([
    loadStaffOverview(),
    UserAttendanceModel.aggregate([
      { $match: { month, user: { $nin: adminIds } } },
      {
        $group: {
          _id: null,
          daysLogged: { $sum: 1 },
          totalMinutes: { $sum: "$workingMinutes" },
          users: { $addToSet: "$user" },
          missingCheckouts: { $sum: { $cond: [{ $and: [{ $eq: ["$status", "checked-in"] }, { $lt: ["$dateString", today] }] }, 1, 0] } },
        },
      },
    ]),
    UserAttendanceModel.aggregate([
      { $match: { month: today.slice(0, 7), dateString: today, user: { $nin: adminIds } } },
      { $group: { _id: null, present: { $sum: 1 }, working: { $sum: { $cond: [{ $eq: ["$status", "checked-in"] }, 1, 0] } } } },
    ]),
    activeDays,
  ]);
  const m = monthStats[0];
  const t = todayStats[0];
  return {
    month,
    today,
    activeEmployees: people.active,
    roles: people.roles,
    presentToday: t?.present ?? 0,
    workingNow: t?.working ?? 0,
    daysLogged: m?.daysLogged ?? 0,
    employeesWithRecords: m?.users?.length ?? 0,
    missingCheckouts: m?.missingCheckouts ?? 0,
    totalMinutes: m?.totalMinutes ?? 0,
    rules: countingRules(month, today, active),
  };
}

/** Every check-in and check-out of a month (or one day), newest first. */
export async function listAttendance(query: AttendanceQuery): Promise<AttendanceListData> {
  await dbConnect();

  const filter = await recordFilterFor(query);
  const [total, docs, overview] = await Promise.all([
    UserAttendanceModel.countDocuments(filter),
    UserAttendanceModel.find(filter)
      .select(RECORD_FIELDS)
      .sort({ dateString: -1, "checkIn.time": -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    loadOverview(query.month, query.today, loadActiveDays(query.month)),
  ]);

  const people = await loadPeople(docs.map((doc: Record<string, unknown>) => doc.user));
  return {
    items: docs.map((doc: Record<string, unknown>) => toRow(doc, people, query.today)),
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) },
    overview,
  };
}

/** Every check-in and check-out of a month for the PDF: all matching records in one go, oldest day first, with only what the report prints. */
export async function listAttendanceForReport(query: AttendanceQuery, cap: number = REPORT_MAX_RECORDS): Promise<DailyReportData> {
  await dbConnect();

  const filter = await recordFilterFor(query);
  const [total, docs] = await Promise.all([
    UserAttendanceModel.countDocuments(filter),
    UserAttendanceModel.find(filter).select(REPORT_FIELDS).sort({ dateString: 1, "checkIn.time": 1, _id: 1 }).limit(cap).lean(),
  ]);

  const people = await loadPeople(docs.map((doc: Record<string, unknown>) => doc.user));
  return { month: query.month, items: docs.map((doc: Record<string, unknown>) => toRow(doc, people, query.today)), total, truncated: total > docs.length };
}

/** One page of people with their month, and how many people match in all. The caller has already connected to the database. */
async function summarizePeople(query: SummaryQuery, activeDays: Promise<Set<string>>): Promise<{ items: EmployeeAttendanceRow[]; total: number }> {
  // Inactive accounts only matter if they were at work this month. Ask about the few inactive ones, not about every record of the month.
  const inactive: Types.ObjectId[] = await UserModel.distinct("_id", { isActive: false });
  const recorded: Types.ObjectId[] = inactive.length ? await UserAttendanceModel.distinct("user", { month: query.month, user: { $in: inactive } }) : [];
  const filter = { $and: [buildEmployeeSearchFilter(query.search, query.role), NOT_ADMIN, { $or: [{ isActive: { $ne: false } }, { _id: { $in: recorded } }] }] };

  const [total, users] = await Promise.all([
    UserModel.countDocuments(filter),
    UserModel.find(filter)
      .select(PERSON_FIELDS_WITH_CREATED)
      .sort({ fullName: 1, _id: 1 })
      .collation(NAME_COLLATION)
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
  ]);

  // No query per person: one for their attendance, one for their leave, both only for this page of people
  const ids = users.map((user: Record<string, unknown>) => user._id);
  const [stats, leaves, active] = await Promise.all([
    ids.length
      ? UserAttendanceModel.aggregate([
          { $match: { month: query.month, user: { $in: ids } } },
          { $sort: { dateString: -1, "checkIn.time": -1 } },
          {
            $group: {
              _id: "$user",
              days: { $sum: 1 },
              // A set, so a day recorded twice (the live index does not forbid it) is still one day
              recordDays: { $addToSet: "$dateString" },
              minutes: { $sum: "$workingMinutes" },
              completedDays: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
              missingCheckouts: { $sum: { $cond: [{ $and: [{ $eq: ["$status", "checked-in"] }, { $lt: ["$dateString", query.today] }] }, 1, 0] } },
              lastDate: { $first: "$dateString" },
              lastStatus: { $first: "$status" },
              lastCheckIn: { $first: "$checkIn.timeString" },
              lastCheckOut: { $first: "$checkOut.timeString" },
            },
          },
        ])
      : [],
    loadLeaveRanges(ids, query.month),
    activeDays,
  ]);
  const byUser = new Map<string, Record<string, unknown>>(stats.map((row: Record<string, unknown>) => [String(row._id), row] as const));

  const items: EmployeeAttendanceRow[] = users.map((user: Record<string, unknown>) => {
    const row = byUser.get(String(user._id));
    const lastDate = row ? text(row.lastDate) : "";
    return {
      employee: toPerson(user),
      days: (row?.days as number) ?? 0,
      minutes: (row?.minutes as number) ?? 0,
      completedDays: (row?.completedDays as number) ?? 0,
      missingCheckouts: (row?.missingCheckouts as number) ?? 0,
      lastDate: lastDate || null,
      lastCheckIn: row ? text(row.lastCheckIn) : "",
      lastCheckOut: row ? text(row.lastCheckOut) : "",
      todayState: row && lastDate === query.today ? stateOf(text(row.lastStatus), lastDate, query.today) : null,
      counts: classifyMonth({
        month: query.month,
        today: query.today,
        isActive: user.isActive !== false,
        createdDay: createdDayOf(user.createdAt),
        recordDays: new Set<string>((row?.recordDays as string[] | undefined) ?? []),
        leaves: leaves.get(String(user._id)) ?? [],
        activeDays: active,
      }).counts,
    };
  });

  return { items, total };
}

/** What the page and the report get back for the people list: everything except what the signed-in person may do, which the route adds. */
export type SummaryResult = Omit<EmployeeSummaryData, "viewer">;

/** One line per person for a month, including people with no attendance at all. */
export async function summarizeEmployees(query: SummaryQuery): Promise<SummaryResult> {
  await dbConnect();

  const activeDays = loadActiveDays(query.month);
  const [{ items, total }, overview] = await Promise.all([summarizePeople(query, activeDays), loadOverview(query.month, query.today, activeDays)]);
  return { items, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) }, overview };
}

/** The same one line per person, for everyone who matches at once (the PDF), not a page of them. */
export async function summarizeEmployeesForReport(query: SummaryQuery, cap: number = REPORT_MAX_EMPLOYEES): Promise<EmployeeReportData> {
  await dbConnect();

  const activeDays = loadActiveDays(query.month);
  const [{ items, total }, active] = await Promise.all([summarizePeople({ ...query, page: 1, limit: cap }, activeDays), activeDays]);
  return { month: query.month, items, total, truncated: total > items.length, rules: countingRules(query.month, query.today, active) };
}
