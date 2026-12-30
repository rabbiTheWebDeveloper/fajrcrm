import mongoose from "mongoose";
import { dbConnect } from "@/service/mongo";
import { PaymentModel } from "@/model/payment-model";
import { PaymentMethodModel } from "@/model/payment-method-model";
import { StudentModel } from "@/model/student-model";
import { TeacherModel } from "@/model/teacher-model";
// Also registers the model `createdBy` / `lastUpdatedBy` are populated from
import { UserModel } from "@/model/user-model";
import { updateStudent } from "@/queries/student-queries";
import { STUDENT_STATUS_CHOICES, academyMoment, formatTaka, splitAcrossMonths, studentStatusChoice } from "@/lib/finance-shared";
import { escapeRegex } from "@/lib/utils";

/** What the student columns of a payment carry: enough for the list, the details and the payment form */
const STUDENT_FIELDS = "fullName studentId administrativeId email phone avatar teacherId course monthlyFee monthlyDue status isActive";

/** A mistake in what was sent (answered with 400), as opposed to something going wrong on the server */
export class PaymentInputError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

/** The academy keeps Bangladesh time (UTC+6, no daylight saving): a "day" picked in a filter is that local day. */
const ACADEMY_OFFSET_MS = 6 * 60 * 60 * 1000;

/** Start (or end) of a "YYYY-MM-DD" day in academy time. Any other text is read the way `new Date` reads it. */
function dayBoundary(value, endOfDay) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value).trim());
  if (!match) {
    const date = new Date(value);
    if (endOfDay) date.setHours(23, 59, 59, 999);
    return date;
  }
  const [year, month, day] = match.slice(1).map(Number);
  const utc = endOfDay ? Date.UTC(year, month - 1, day, 23, 59, 59, 999) : Date.UTC(year, month - 1, day);
  return new Date(utc - ACADEMY_OFFSET_MS);
}

const idsOf = (docs) => docs.map((doc) => doc._id);

/** Students taught by a teacher whose ID or name matches */
async function studentIdsOfTeachers(regex) {
  const teachers = await TeacherModel.find({ $or: [{ teacherId: regex }, { fullName: regex }] })
    .select("_id")
    .lean();
  if (teachers.length === 0) return [];
  return idsOf(await StudentModel.find({ teacherId: { $in: idsOf(teachers) } }).select("_id").lean());
}

/**
 * The month the New sales / After sales split is measured against: the chosen billing month ("November 2026"), or
 * the current month when none is chosen. Both ends are academy-time month boundaries.
 */
function segmentMonth(month) {
  const parsed = month && month !== "all" ? new Date(Date.parse(`${month} 1`)) : null;
  let year;
  let index;
  if (parsed && !isNaN(parsed.getTime())) {
    year = parsed.getFullYear();
    index = parsed.getMonth();
  } else {
    const now = new Date(Date.now() + ACADEMY_OFFSET_MS);
    year = now.getUTCFullYear();
    index = now.getUTCMonth();
  }
  return {
    start: new Date(Date.UTC(year, index, 1) - ACADEMY_OFFSET_MS),
    next: new Date(Date.UTC(year, index + 1, 1) - ACADEMY_OFFSET_MS),
  };
}

/**
 * The students whose account was created during that month (`joined`) and after it (`later`). Everyone else joined
 * before it. This is the same rule the After Sales dashboard uses: a student is a new sale in the month their
 * account is created, and after sales from the next month on.
 */
async function studentsByJoinMonth(month) {
  const { start, next } = segmentMonth(month);
  const rows = await StudentModel.find({ createdAt: { $gte: start } }).select("createdAt").lean();
  return {
    joined: rows.filter((row) => row.createdAt < next).map((row) => row._id),
    later: rows.filter((row) => row.createdAt >= next).map((row) => row._id),
  };
}

/** The query condition for one tab: "new-sales", "after-sales", or null for every payment */
function segmentCondition(segment, { joined, later }) {
  if (segment === "new-sales") return { student: { $in: joined } };
  if (segment === "after-sales") return { student: { $nin: [...joined, ...later] } };
  return null;
}

/**
 * Turns the list filters into a MongoDB query.
 *
 * `segment` is the tab: "new-sales" keeps the invoices of students who joined in the billing month on screen,
 * "after-sales" those of students who joined before it.
 *
 * `search` is the one search box: it matches the transaction / invoice / MR number, the payer's TRX ID, the student
 * (name, student ID, administrative ID, email, phone) and the student's teacher (name, ID). `studentId` and
 * `teacherId` narrow to one student or teacher and are kept for the callers that send them. The student and
 * teacher lookups run side by side.
 */
async function buildPaymentQuery({
  startDate = "",
  endDate = "",
  status = "",
  type = "",
  search = "",
  studentId = "",
  teacherId = "",
  month = "",
  createdBy = "",
  segment = "",
} = {}) {
  const query = {};
  // Payments recorded by one office user (a User ID); anything else is ignored
  if (/^[0-9a-fA-F]{24}$/.test(String(createdBy).trim())) query.createdBy = String(createdBy).trim();
  if (status && status !== "all") query.status = status;
  if (type && type !== "all") query.type = type;
  if (month && month !== "all") query.month = month;

  if (startDate || endDate) {
    query.createdAt = {};
    if (startDate) query.createdAt.$gte = dayBoundary(startDate, false);
    if (endDate) query.createdAt.$lte = dayBoundary(endDate, true);
  }

  const searchText = search.trim();
  const studentText = studentId.trim();
  const teacherText = teacherId.trim();
  const searchRegex = searchText ? { $regex: escapeRegex(searchText), $options: "i" } : null;
  const studentIsObjectId = /^[0-9a-fA-F]{24}$/.test(studentText);

  const wantsSegment = segment === "new-sales" || segment === "after-sales";

  const [searchStudents, searchTeacherStudents, namedStudents, namedTeacherStudents, joinGroups] = await Promise.all([
    searchRegex
      ? StudentModel.find({
          $or: [{ studentId: searchRegex }, { administrativeId: searchRegex }, { fullName: searchRegex }, { email: searchRegex }, { phone: searchRegex }],
        })
          .select("_id")
          .lean()
      : [],
    searchRegex ? studentIdsOfTeachers(searchRegex) : [],
    studentText && !studentIsObjectId
      ? StudentModel.find({
          $or: [
            { studentId: { $regex: escapeRegex(studentText), $options: "i" } },
            { fullName: { $regex: escapeRegex(studentText), $options: "i" } },
          ],
        })
          .select("_id")
          .lean()
      : [],
    teacherText ? studentIdsOfTeachers({ $regex: escapeRegex(teacherText), $options: "i" }) : [],
    wantsSegment ? studentsByJoinMonth(month) : null,
  ]);

  const andConditions = [];

  if (joinGroups) andConditions.push(segmentCondition(segment, joinGroups));

  if (searchRegex) {
    const searchConditions = [{ transactionId: searchRegex }, { invoiceId: searchRegex }, { mrNumber: searchRegex }, { trxId: searchRegex }];
    const studentIds = [...idsOf(searchStudents), ...searchTeacherStudents];
    if (studentIds.length > 0) searchConditions.push({ student: { $in: studentIds } });
    andConditions.push({ $or: searchConditions });
  }

  if (studentText) {
    andConditions.push({ student: studentIsObjectId ? studentText : { $in: idsOf(namedStudents) } });
  }

  // No matching teacher (or a teacher without students) gives an empty $in, which matches nothing
  if (teacherText) andConditions.push({ student: { $in: namedTeacherStudents } });

  if (andConditions.length > 0) query.$and = andConditions;

  return query;
}

/** Adds `student.teacherInfo` to each payment with one teacher query for the whole page (not one per row). */
async function attachTeachers(payments) {
  const teacherIds = [...new Set(payments.map((p) => p.student?.teacherId).filter(Boolean).map(String))];
  if (teacherIds.length === 0) return payments;

  const teachers = await TeacherModel.find({ _id: { $in: teacherIds } })
    .select("fullName avatar")
    .lean();
  const byId = new Map(teachers.map((t) => [String(t._id), t]));

  for (const payment of payments) {
    const teacher = payment.student?.teacherId && byId.get(String(payment.student.teacherId));
    if (teacher) payment.student.teacherInfo = { name: teacher.fullName, avatar: teacher.avatar || "" };
  }
  return payments;
}

/**
 * Get paginated list of payments with date range filter.
 * `withTeacher: false` skips the assigned-teacher lookup (the export does not print it).
 */
export async function getAllPayments(filters = {}, { withTeacher = true } = {}) {
  await dbConnect();
  const query = await buildPaymentQuery(filters);
  const { page = 1, limit = 20 } = filters;

  const skip = (page - 1) * limit;
  const [payments, totals] = await Promise.all([
    PaymentModel.find(query)
      .populate("student", STUDENT_FIELDS)
      .populate("course", "title")
      .populate("createdBy", "fullName avatar role")
      .populate("lastUpdatedBy", "fullName avatar role")
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    // The row count and the amount total in one pass
    PaymentModel.aggregate([
      { $match: castForAggregate(query) },
      { $group: { _id: null, total: { $sum: 1 }, totalAmount: { $sum: "$amount" } } },
    ]),
  ]);

  const total = totals[0]?.total || 0;

  return {
    payments: withTeacher ? await attachTeachers(payments) : payments,
    total,
    page,
    totalPages: Math.ceil(total / limit),
    totalAmount: totals[0]?.totalAmount || 0,
  };
}

/** `aggregate()` does not cast like `find()` does: a student ID sent as text has to become an ObjectId first. */
function castForAggregate(query) {
  return PaymentModel.find(query).cast(PaymentModel);
}

/**
 * Get a single payment by ID
 */
export async function getPaymentById(id) {
  await dbConnect();
  const payment = await PaymentModel.findById(id)
    .populate("student", STUDENT_FIELDS)
    .populate("course", "title")
    .populate("createdBy", "fullName avatar role")
    .populate("lastUpdatedBy", "fullName avatar role")
    .lean();

  if (payment) await attachTeachers([payment]);
  return payment;
}

/**
 * The method fields of a payment for what the form sent as `paymentMethodRef`: a named method's ID gives its ID,
 * its name and its general kind; an empty value clears the named method and leaves the kind to the caller.
 */
export async function paymentMethodFields(ref) {
  const id = String(ref?._id ?? ref ?? "").trim();
  if (!id) return { paymentMethodRef: null, paymentMethodName: "" };
  if (!mongoose.isValidObjectId(id)) throw new PaymentInputError("Choose a payment method from the list.");

  await dbConnect();
  const method = await PaymentMethodModel.findById(id).select("name category").lean();
  if (!method) throw new PaymentInputError("That payment method no longer exists. Choose another one.");
  return { paymentMethodRef: method._id, paymentMethodName: method.name, paymentMethod: method.category };
}

/** Returns all non-cancelled monthly/installment billing months already recorded for a student */
export async function getStudentBilledMonths(studentId) {
  if (!studentId || !mongoose.isValidObjectId(studentId)) return [];
  await dbConnect();
  const rows = await PaymentModel.find({
    student: studentId,
    type: { $in: ["monthly-fee", "installment"] },
    status: { $ne: "cancelled" },
    month: { $nin: ["", null] },
  })
    .select("month status amount")
    .lean();
  return rows.map((r) => ({ month: r.month, status: r.status, amount: r.amount }));
}

/**
 * Returns all non-cancelled payment records belonging to a multi-month `batchId`,
 * populated with student, teacher, and course details for combined invoice generation.
 */
export async function getPaymentsByBatchId(batchId) {
  const cleanId = String(batchId || "").trim();
  if (!cleanId) return [];
  await dbConnect();
  const rows = await PaymentModel.find({
    batchId: cleanId,
    status: { $ne: "cancelled" },
  })
    .populate("student", "fullName studentId administrativeId email phone avatar teacherId")
    .populate("course", "title")
    .sort({ createdAt: 1 })
    .lean();

  const teacherIds = [...new Set(rows.map((r) => r.student?.teacherId?.toString()).filter(Boolean))];
  let teacherMap = {};
  if (teacherIds.length > 0) {
    const teachers = await TeacherModel.find({ _id: { $in: teacherIds } }).select("fullName avatar").lean();
    teacherMap = Object.fromEntries(teachers.map((t) => [t._id.toString(), { name: t.fullName, avatar: t.avatar || "" }]));
  }

  return rows.map((r) => ({
    ...r,
    student: r.student
      ? {
          ...r.student,
          teacherInfo: r.student.teacherId ? (teacherMap[r.student.teacherId.toString()] || null) : null,
        }
      : null,
  }));
}

/** Normalizes custom per-month entries [{ month, amount }] if provided */
function entriesOf(body) {
  if (!Array.isArray(body.entries) || body.entries.length === 0) return null;
  if (body.entries.length > 24) throw new PaymentInputError("Choose at most 24 months for one payment.");
  const seen = new Set();
  const list = [];
  for (const raw of body.entries) {
    const month = String(raw?.month ?? "").trim();
    const amount = Number(raw?.amount);
    if (!month) throw new PaymentInputError("Every entry must include a billing month.");
    if (seen.has(month)) throw new PaymentInputError(`Duplicate month "${month}" in payment entries.`);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new PaymentInputError(`Amount for ${month} must be greater than 0.`);
    }
    seen.add(month);
    list.push({ month, amount: Math.round(amount * 100) / 100 });
  }
  return list;
}

/** The billing months a new payment covers, as sent in `months` (or the single `month`), without repeats */
function monthsOf(body) {
  const list = Array.isArray(body.months) ? body.months : [body.month];
  const months = [...new Set(list.map((month) => String(month ?? "").trim()).filter(Boolean))];
  if (months.length > 24) throw new PaymentInputError("Choose at most 24 months for one payment.");
  return months;
}

/**
 * Records a payment and returns the saved records.
 *
 * Supports both:
 *  - `entries: [{ month: "November 2026", amount: 5000 }, { month: "January 2027", amount: 2000 }]` (custom per-month split, cross-year)
 *  - `months: ["January 2025", "February 2025"]` + `amount` (auto-divided via `splitAcrossMonths`)
 *
 * Each month is saved as one record sharing a `batchId` inside a single MongoDB transaction so monthly reports,
 * teacher salaries, and dashboards stay accurate.
 */
export async function createPayments(body, { actorId = null } = {}) {
  await dbConnect();
  const customEntries = entriesOf(body);
  const months = customEntries ? customEntries.map((e) => e.month) : monthsOf(body);
  const data = { ...body, createdBy: actorId, lastUpdatedBy: actorId };
  // Not payment fields: the months are saved one record each, the student status belongs to the student
  delete data.months;
  delete data.entries;
  delete data.studentStatus;

  if (data.paymentMethodRef !== undefined) Object.assign(data, await paymentMethodFields(data.paymentMethodRef));
  if (data.paymentDate !== undefined) data.paymentDate = academyMoment(data.paymentDate);
  // A completed payment is dated the day it was paid; without that day, now
  if (data.status === "completed" && !data.paidAt) data.paidAt = data.paymentDate ?? new Date();

  const paymentType = data.type || "monthly-fee";
  if (data.student && months.length > 0 && (paymentType === "monthly-fee" || paymentType === "installment")) {
    const taken = await PaymentModel.find({
      student: data.student,
      month: { $in: months },
      type: { $in: ["monthly-fee", "installment"] },
      status: { $ne: "cancelled" },
    })
      .select("month")
      .lean();

    if (taken.length > 0) {
      const takenMonths = months.filter((month) => taken.some((payment) => payment.month === month));
      throw new PaymentInputError(`A monthly fee payment record for this student for ${takenMonths.join(", ")} already exists.`);
    }
  }

  if (months.length <= 1) {
    const singleAmount = customEntries ? customEntries[0].amount : data.amount;
    const payment = new PaymentModel({ ...data, amount: singleAmount, month: months[0] ?? "" });
    await payment.save();
    return [payment.toObject()];
  }

  let amounts;
  if (customEntries) {
    amounts = customEntries.map((e) => e.amount);
  } else {
    const student = await StudentModel.findById(data.student).select("monthlyFee").lean();
    amounts = splitAcrossMonths(Number(data.amount) || 0, months.length, Number(student?.monthlyFee) || 0);
    const emptyFrom = amounts.findIndex((amount) => amount <= 0);
    if (emptyFrom >= 0) {
      throw new PaymentInputError(
        `${formatTaka(Number(data.amount) || 0)} does not reach ${months.slice(emptyFrom).join(", ")}. Remove ${emptyFrom === months.length - 1 ? "that month" : "those months"} or raise the amount.`
      );
    }
  }

  const batchId = new mongoose.Types.ObjectId().toString();
  let saved = [];
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      saved = [];
      for (const [index, month] of months.entries()) {
        const payment = new PaymentModel({ ...data, month, amount: amounts[index], batchId });
        await payment.save({ session });
        saved.push(payment.toObject());
      }
    });
  } finally {
    await session.endSession();
  }
  return saved;
}

/**
 * Keeps the student in step with a payment that was just saved.
 *
 * `studentStatus` is the status chosen in the payment form ("active", "pause" or "discontinue"): it is applied as
 * chosen. Without one, a payment that has just become completed switches an inactive student to Active (and dates
 * the admission if it has no date), as it always did.
 *
 * Returns `{ before, after }` when the student's status changed, otherwise null.
 */
export async function syncStudentAfterPayment(studentId, { studentStatus = "", becameCompleted = false, actorId = null } = {}) {
  if (!studentId) return null;
  await dbConnect();
  const student = await StudentModel.findById(studentId).select("status isActive admissionDate").lean();
  if (!student) return null;

  if (STUDENT_STATUS_CHOICES.includes(studentStatus)) {
    const unchanged = studentStatusChoice(student.status) === studentStatus && (studentStatus !== "active" || student.isActive !== false);
    if (unchanged) return null;
    await updateStudent(studentId, { status: studentStatus }, { actorId });
    return { before: student.status ?? "", after: studentStatus };
  }

  if (becameCompleted && (student.status === "inactive" || student.isActive === false)) {
    const update = { status: "active", isActive: true };
    if (!student.admissionDate) update.admissionDate = new Date();
    await StudentModel.updateOne({ _id: studentId }, { $set: update });
    return { before: student.status ?? "", after: "active" };
  }
  return null;
}

/**
 * Students for the "Payment Record" form's search: a short list of light rows, never the whole collection. Matches
 * the student ID and the administrative (ERP) ID first of all, and also the name, email and phone.
 */
export async function searchStudentsForPayment(search = "", limit = 20) {
  await dbConnect();
  const text = String(search).trim();
  const size = Math.max(1, Math.min(50, Number(limit) || 20));

  const query = {};
  if (text) {
    const regex = { $regex: escapeRegex(text), $options: "i" };
    query.$or = [{ studentId: regex }, { administrativeId: regex }, { fullName: regex }, { email: regex }, { phone: regex }];
  }

  const students = await StudentModel.find(query)
    .select("fullName studentId administrativeId email phone teacherId course monthlyFee monthlyDue status isActive")
    .populate("course", "title")
    .sort(text ? { fullName: 1 } : { createdAt: -1 })
    .limit(size)
    .lean();

  const teacherIds = [...new Set(students.map((s) => s.teacherId).filter(Boolean).map(String))];
  if (teacherIds.length > 0) {
    const teachers = await TeacherModel.find({ _id: { $in: teacherIds } })
      .select("fullName avatar")
      .lean();
    const byId = new Map(teachers.map((t) => [String(t._id), t]));
    for (const s of students) {
      const teacher = s.teacherId && byId.get(String(s.teacherId));
      if (teacher) s.teacherInfo = { name: teacher.fullName, avatar: teacher.avatar || "" };
    }
  }

  return students;
}

const STATUSES = ["completed", "pending", "refunded", "failed", "cancelled"];

/** Folds `{ key, count, amount }` rows into one row per key, biggest amount first */
function foldBy(rows, keyOf) {
  const byKey = new Map();
  for (const row of rows) {
    const key = keyOf(row) || "other";
    const entry = byKey.get(key) ?? { key, count: 0, amount: 0 };
    entry.count += row.count;
    entry.amount += row.amount;
    byKey.set(key, entry);
  }
  return [...byKey.values()].sort((a, b) => b.amount - a.amount);
}

/**
 * Get revenue statistics.
 *
 * Returns the three card totals older callers read (`monthlyRevenue`, `pendingDues`, `refunded`, `monthlyChange`)
 * plus `summary`: counts and amounts per status, what was collected per payment method and per payment type, and the
 * collected amount of the month before the chosen one. Everything follows the list filters except the status filter,
 * so the breakdown always shows every status. Two aggregations in all (it used to take four, after building the
 * filter twice).
 */
export async function getRevenueStats(filters = {}) {
  await dbConnect();

  const statsFilters = { ...filters };
  delete statsFilters.status;
  // The "recorded by" chart compares the users, so choosing one of them must not empty it
  delete statsFilters.createdBy;
  // The tab is applied to the grouped rows below, so one pass also gives the totals of the other tabs
  const segment = statsFilters.segment === "new-sales" || statsFilters.segment === "after-sales" ? statsFilters.segment : "";
  delete statsFilters.segment;

  const [builtQuery, joinGroups] = await Promise.all([buildPaymentQuery(statsFilters), studentsByJoinMonth(statsFilters.month)]);
  const query = castForAggregate(builtQuery);

  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0);

  // For comparison vs last month
  let lastMonthRevenueQuery = null;
  let previousMonth = null;
  if (statsFilters.month && statsFilters.month !== "all") {
    const d = new Date(Date.parse(statsFilters.month + " 1"));
    if (!isNaN(d.getTime())) {
      d.setMonth(d.getMonth() - 1);
      previousMonth = d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
      lastMonthRevenueQuery = { ...query, month: previousMonth, status: "completed" };
    }
  } else {
    lastMonthRevenueQuery = {
      ...query,
      status: "completed",
      createdAt: { $gte: startOfLastMonth, $lte: endOfLastMonth }
    };
  }

  // On a tab, the month before is split by who had joined by then, not by this month's students
  if (segment && lastMonthRevenueQuery) {
    const comparedMonth = previousMonth ?? startOfLastMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    const condition = segmentCondition(segment, await studentsByJoinMonth(comparedMonth));
    lastMonthRevenueQuery.$and = [...(lastMonthRevenueQuery.$and ?? []), condition];
  }

  const [groups, lastMonthRevenueAgg] = await Promise.all([
    PaymentModel.aggregate([
      { $match: query },
      {
        $group: {
          _id: {
            status: "$status",
            method: "$paymentMethod",
            type: "$type",
            createdBy: "$createdBy",
            // Which tab the payment belongs to, from when its student joined
            segment: {
              $switch: {
                branches: [
                  { case: { $in: ["$student", joinGroups.joined] }, then: "new-sales" },
                  { case: { $in: ["$student", joinGroups.later] }, then: "later" },
                ],
                default: "after-sales",
              },
            },
          },
          count: { $sum: 1 },
          amount: { $sum: "$amount" },
          // Only what was created this calendar month, for the card totals when no month or date is chosen
          amountThisMonth: { $sum: { $cond: [{ $gte: ["$createdAt", startOfMonth] }, "$amount", 0] } },
        },
      },
    ]),
    lastMonthRevenueQuery ? PaymentModel.aggregate([
      { $match: lastMonthRevenueQuery },
      { $group: { _id: null, total: { $sum: "$amount" } } }
    ]) : Promise.resolve([])
  ]);

  const allRows = groups.map((g) => ({ ...g._id, count: g.count, amount: g.amount, amountThisMonth: g.amountThisMonth }));
  const rows = segment ? allRows.filter((row) => row.segment === segment) : allRows;
  const totalOf = (list) => ({ count: list.reduce((sum, row) => sum + row.count, 0), amount: list.reduce((sum, row) => sum + row.amount, 0) });
  const statuses = Object.fromEntries(STATUSES.map((status) => [status, { count: 0, amount: 0, amountThisMonth: 0 }]));
  for (const row of rows) {
    const entry = (statuses[row.status] ??= { count: 0, amount: 0, amountThisMonth: 0 });
    entry.count += row.count;
    entry.amount += row.amount;
    entry.amountThisMonth += row.amountThisMonth;
  }

  // If no Target Month filter and no date range filter is active, fall back to current calendar month for Monthly Revenue and Refunds
  const calendarMonthOnly = !statsFilters.month && !statsFilters.startDate && !statsFilters.endDate;
  const monthly = calendarMonthOnly ? statuses.completed.amountThisMonth : statuses.completed.amount;
  const ref = calendarMonthOnly ? statuses.refunded.amountThisMonth : statuses.refunded.amount;
  const pending = statuses.pending.amount;
  const lastMonthly = lastMonthRevenueAgg[0]?.total || 0;

  const monthlyChange = lastMonthly > 0
    ? (((monthly - lastMonthly) / lastMonthly) * 100).toFixed(1)
    : 0;

  const collected = rows.filter((row) => row.status === "completed");
  const collectedAmount = statuses.completed.amount;

  // Who recorded the payments: one row per office user, most payments first. Payments nobody is recorded for
  // (online, student-submitted, older records) are counted apart.
  const creatorRows = foldBy(rows.filter((row) => row.createdBy), (row) => String(row.createdBy)).sort((a, b) => b.count - a.count || b.amount - a.amount);
  const creators = creatorRows.length
    ? await UserModel.find({ _id: { $in: creatorRows.map((row) => row.key) } }).select("fullName avatar role").lean()
    : [];
  const creatorById = new Map(creators.map((user) => [String(user._id), user]));
  const unrecorded = rows.filter((row) => !row.createdBy);

  return {
    monthlyRevenue: monthly,
    pendingDues: pending,
    refunded: ref,
    monthlyChange: Number(monthlyChange),
    summary: {
      statuses: Object.fromEntries(Object.entries(statuses).map(([status, s]) => [status, { count: s.count, amount: s.amount }])),
      total: totalOf(rows),
      // Every tab's size, whichever tab is open
      segments: {
        all: totalOf(allRows),
        "new-sales": totalOf(allRows.filter((row) => row.segment === "new-sales")),
        "after-sales": totalOf(allRows.filter((row) => row.segment === "after-sales")),
      },
      collectedByMethod: foldBy(collected, (row) => row.method),
      collectedByType: foldBy(collected, (row) => row.type),
      byCreator: creatorRows.map((row) => ({
        userId: row.key,
        name: creatorById.get(row.key)?.fullName || "Deleted user",
        avatar: creatorById.get(row.key)?.avatar || "",
        role: creatorById.get(row.key)?.role || "",
        count: row.count,
        amount: row.amount,
      })),
      withoutCreator: totalOf(unrecorded),
      // Only a chosen billing month has a "month before" to compare with
      previous: previousMonth
        ? {
            month: previousMonth,
            collected: lastMonthly,
            change: lastMonthly > 0 ? Number((((collectedAmount - lastMonthly) / lastMonthly) * 100).toFixed(1)) : null,
          }
        : null,
    },
  };
}

/**
 * Get revenue chart data by month (last 6 months)
 */
export async function getRevenueChartData() {
  await dbConnect();
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ year: d.getFullYear(), month: d.getMonth() });
  }

  const data = await Promise.all(
    months.map(async ({ year, month }) => {
      const start = new Date(year, month, 1);
      const end = new Date(year, month + 1, 0, 23, 59, 59);
      const agg = await PaymentModel.aggregate([
        { $match: { status: "completed", createdAt: { $gte: start, $lte: end } } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]);
      return {
        month: start.toLocaleString("default", { month: "short" }),
        revenue: agg[0]?.total || 0,
      };
    })
  );
  return data;
}

/**
 * Get payments for a specific student
 */
export async function getPaymentsByStudent(studentId) {
  await dbConnect();
  return PaymentModel.find({ student: studentId })
    .populate("course", "title")
    .sort({ createdAt: -1 })
    .lean();
}
