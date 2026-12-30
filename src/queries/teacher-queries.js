import mongoose from "mongoose";
import { dbConnect } from "@/service/mongo";
import { TeacherModel } from "@/model/teacher-model";
import { CourseModel } from "@/model/course-model";
import { UserModel } from "@/model/user-model";
import { PaymentInfoModel } from "@/model/paymentInfo-model";
import { TeacherCategoryModel } from "@/model/teacher-category-model";
import { escapeRegex } from "@/lib/utils";
import { loadStampUsers, withStampUsers, updateStamp } from "@/lib/record-stamp";
import { groupTeacherStatusCounts } from "@/lib/teacher-status";
import { normalizePhone } from "@/lib/teacher-registration";
import { academyClock, dateKeyOf } from "@/lib/student-dashboard-shared";
import { stintsOf } from "@/lib/teacher-assignment-periods";
import { handOverRoutine, retireRoutine } from "@/queries/student-routine-queries";

/**
 * Get paginated list of teachers.
 *
 * `withStatusCounts` (full list only) adds `statusCounts`: how many teachers each status has under the same search
 * and filters, leaving the Status filter itself out, so every status card of the Teachers page shows what clicking
 * it would list.
 */
export async function getAllTeachers({
  page = 1,
  limit = 10,
  search = "",
  status = "",
  version = "",
  category = "",
  idCardStatus = "",
  salaryType = "",
  startDate = "",
  endDate = "",
  salaryMonth = "",
  salaryScope = "",
  simple = false,
  minimal = false,
  withStatusCounts = false,
  withFinancialSummary = false,
} = {}) {
  await dbConnect();

  const query = {};
  if (status && status !== "all") query.status = status;
  if (version && version !== "all") query.version = version;
  if (category && category !== "all") query.category = category;
  if (idCardStatus && idCardStatus !== "all") query.idCardStatus = idCardStatus;
  if (salaryType && salaryType !== "all") query.salaryType = salaryType;

  if (startDate || endDate) {
    const dateQuery = {};
    if (startDate) {
      const s = new Date(startDate);
      if (!isNaN(s.getTime())) {
        s.setHours(0, 0, 0, 0);
        dateQuery.$gte = s;
      }
    }
    if (endDate) {
      const e = new Date(endDate);
      if (!isNaN(e.getTime())) {
        e.setHours(23, 59, 59, 999);
        dateQuery.$lte = e;
      }
    }
    if (Object.keys(dateQuery).length > 0) {
      query.createdAt = dateQuery;
    }
  }

  if (search && search.trim()) {
    const escaped = escapeRegex(search.trim());
    query.$or = [
      { fullName: { $regex: escaped, $options: "i" } },
      { email: { $regex: escaped, $options: "i" } },
      { teacherId: { $regex: escaped, $options: "i" } },
      { specialization: { $regex: escaped, $options: "i" } },
    ];
  }

  const isMinimal = Boolean(simple || minimal);
  if (isMinimal) {
    const skip = (page - 1) * limit;
    const [teachers, total] = await Promise.all([
      TeacherModel.find(query)
        .select("_id fullName teacherId avatar status specialization email gender phone")
        .sort({ fullName: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      TeacherModel.countDocuments(query),
    ]);

    return {
      teachers,
      total,
      page,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  // Every filter but Status, for the status counts. An aggregation does not cast as find() does, so the
  // designation (category) id is turned into an ObjectId here.
  const { status: _statusFilter, ...countQuery } = query;
  if (typeof countQuery.category === "string" && mongoose.isValidObjectId(countQuery.category)) {
    countQuery.category = new mongoose.Types.ObjectId(countQuery.category);
  }

  const skip = (page - 1) * limit;
  const [teachers, total, statusRows, financialResult] = await Promise.all([
    TeacherModel.find(query)
      .populate("category")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    TeacherModel.countDocuments(query),
    withStatusCounts
      ? TeacherModel.aggregate([{ $match: countQuery }, { $group: { _id: "$status", n: { $sum: 1 } } }])
      : null,
    withFinancialSummary
      ? import("@/queries/teacher-salary-calculator-queries").then((m) =>
          m.readFilteredTeachersSalarySummary(query, salaryMonth, salaryScope)
        )
      : null,
  ]);

  // Who added and last changed each teacher, as { _id, fullName, avatar, role }
  const stampUsers = await loadStampUsers(teachers);
  teachers.forEach((t) => Object.assign(t, withStampUsers(t, stampUsers)));

  // Attach PaymentInfo to teachers
  if (teachers.length > 0) {
    const emails = teachers.map(t => t.email).filter(Boolean);
    const users = await UserModel.find({ email: { $in: emails } }).select('_id email').lean();
    const emailToUserId = {};
    users.forEach(u => emailToUserId[u.email] = u._id.toString());
    
    const searchIds = [...teachers.map(t => t._id)];
    users.forEach(u => searchIds.push(u._id));

    const paymentInfos = await PaymentInfoModel.find({ userId: { $in: searchIds } }).lean();
    const idToPaymentInfo = {};
    paymentInfos.forEach(p => idToPaymentInfo[p.userId.toString()] = p);
    
    // Fetch all students assigned to these teachers
    const { StudentModel } = await import("@/model/student-model");
    const teacherObjectIds = teachers.map(t => t._id);
    const allStudents = await StudentModel.find({ teacherId: { $in: teacherObjectIds } })
      .select("fullName phone studentId teacherId email gender status course teacherHistory classStartingDate createdAt")
      .populate("course", "title courseId")
      .lean();
    
    teachers.forEach(t => {
      const tId = t._id.toString();
      const uId = t.email && emailToUserId[t.email];
      t.paymentInfo = idToPaymentInfo[tId] || (uId ? idToPaymentInfo[uId] : null) || null;
      
      // Filter students for this teacher
      const assigned = allStudents.filter(s => s.teacherId?.toString() === tId);
      // Students assigned right now (every status), and of those the active ones
      t.studentCount = assigned.length;
      t.activeStudentCount = assigned.filter(s => (s.status || "active") === "active").length;
      if (financialResult?.byTeacher?.[tId]) {
        // Students the teacher had in the summary's month (and scope), like the fee and salary beside it
        t.monthStudentCount = financialResult.byTeacher[tId].students;
        t.monthlyFeeTotal = financialResult.byTeacher[tId].monthlyFee;
        t.earnedSoFar = financialResult.byTeacher[tId].earnedSalary;
        t.fullMonthSalary = financialResult.byTeacher[tId].fullSalary;
      }
      t.studentsList = assigned.map(s => {
        const activeEntry = (s.teacherHistory || []).slice().reverse().find(
          h => h.teacher?.toString() === tId && !h.unassignedAt
        );
        return {
          _id: s._id,
          fullName: s.fullName,
          phone: s.phone || "",
          email: s.email || "",
          gender: s.gender || "male",
          studentId: s.studentId,
          status: s.status || "active",
          course: s.course,
          assignedAt: activeEntry?.assignedAt || s.classStartingDate || s.createdAt || null,
          note: activeEntry?.note || "",
        };
      });
    });
  }

  return {
    teachers,
    total,
    page,
    totalPages: Math.ceil(total / limit),
    ...(statusRows ? { statusCounts: groupTeacherStatusCounts(statusRows) } : {}),
    ...(financialResult?.summary ? { financialSummary: financialResult.summary } : {}),
  };
}

/**
 * Get a single teacher by ID with their courses
 */
export async function getTeacherById(id) {
  await dbConnect();
  const teacher = await TeacherModel.findById(id).populate("category").lean();
  if (!teacher) return null;

  const courses = await CourseModel.find({ instructor: id })
    .select("title status enrolledCount category")
    .lean();

  const teacherId = teacher._id.toString();
  let pInfo = await PaymentInfoModel.findOne({ userId: teacherId }).lean();
  
  if (!pInfo && teacher.email) {
    const user = await UserModel.findOne({ email: teacher.email }).select('_id').lean();
    if (user) {
      pInfo = await PaymentInfoModel.findOne({ userId: user._id }).lean();
    }
  }

  if (pInfo) {
    teacher.paymentInfo = pInfo;
  }

  const stampUsers = await loadStampUsers([teacher]);

  return { ...teacher, ...withStampUsers(teacher, stampUsers), courses };
}

/**
 * Create a new teacher.
 * Normalizes empty-string email → undefined so the sparse unique index
 * is never triggered by teachers without an email address.
 * `actorId` is the signed-in office user, recorded as `createdBy` / `lastUpdatedBy` (null for a self-registration).
 */
export async function createTeacher(data, { actorId = null } = {}) {
  await dbConnect();

  // Who created it comes from the sign-in only, never from the request body
  data = { ...data, createdBy: actorId, lastUpdatedBy: actorId, lastUpdatedAt: actorId ? new Date() : null };

  // Normalize: treat empty / whitespace-only email as "no email"
  if (!data.email || !data.email.trim()) {
    data = { ...data, email: undefined };
  }

  if (data.category === "") {
    delete data.category;
  }

  const teacher = new TeacherModel(data);
  await teacher.save();
  return teacher.toObject();
}

/**
 * Update a teacher by ID.
 * `actorId` is the signed-in office user, recorded as `lastUpdatedBy` (left as it was when there is none).
 */
export async function updateTeacher(id, data, { actorId = null } = {}) {
  await dbConnect();

  // Who created and last changed it comes from the sign-in only, never from the request body
  delete data.createdBy;
  delete data.lastUpdatedBy;
  delete data.lastUpdatedAt;
  Object.assign(data, updateStamp(actorId));

  if (data.category === "") {
    data.category = undefined;
  }

  if (data.paymentInfo) {
    // 1. Update/insert payment info directly linked to the Teacher's own ID
    await PaymentInfoModel.findOneAndUpdate(
      { userId: id },
      { $set: { ...data.paymentInfo, userModel: "Teacher" } },
      { upsert: true }
    );

    // 2. Also update/insert linked to the User ID if it exists
    const teacherForEmail = await TeacherModel.findById(id).select('email').lean();
    if (teacherForEmail && teacherForEmail.email) {
      const user = await UserModel.findOne({ email: teacherForEmail.email }).select('_id').lean();
      if (user) {
        await PaymentInfoModel.findOneAndUpdate(
          { userId: user._id },
          { $set: { ...data.paymentInfo, userModel: "Teacher" } },
          { upsert: true }
        );
      }
    }
    delete data.paymentInfo;
  }

  // Same phone shape the model stores on create (save hooks do not run on findByIdAndUpdate)
  for (const field of ["phone", "emergencyContactNumber"]) {
    if (typeof data[field] === "string") data[field] = normalizePhone(data[field]);
  }

  const teacher = await TeacherModel.findByIdAndUpdate(
    id,
    { $set: data },
    { new: true, runValidators: true }
  ).lean();
  return teacher;
}

/**
 * Delete a teacher by ID
 */
export async function deleteTeacher(id) {
  await dbConnect();
  await TeacherModel.findByIdAndDelete(id);
  return { success: true };
}

/**
 * Get teacher dashboard stats
 */
export async function getTeacherDashboardStats() {
  await dbConnect();
  const [total, active, onLeave] = await Promise.all([
    TeacherModel.countDocuments(),
    TeacherModel.countDocuments({ status: "active" }),
    TeacherModel.countDocuments({ status: "on-leave" }),
  ]);

  // Average rating
  const ratingAgg = await TeacherModel.aggregate([
    { $match: { totalRatings: { $gt: 0 } } },
    { $group: { _id: null, avgRating: { $avg: "$rating" } } },
  ]);
  const avgRating = ratingAgg[0]?.avgRating?.toFixed(1) || 0;

  return { total, active, onLeave, avgRating };
}

// ─── TEACHER CATEGORIES ───────────────────────────────────────────────────────

export async function getTeacherCategories() {
  await dbConnect();
  let categories = await TeacherCategoryModel.find({}).sort({ name: 1 }).lean();
  if (categories.length === 0) {
    const defaults = [
      { name: "Senior Teacher", description: "Highly experienced senior teacher" },
      { name: "Junior Teacher", description: "Regular junior teacher" },
      { name: "Kids Specialist Teacher", description: "Specialized in teaching children" },
      { name: "Kids Junior Teacher", description: "Junior teacher for children" },
      { name: "Kids Basic Teacher", description: "Basic teacher for children" },
      { name: "Hifz Teacher", description: "Specialized in Quran memorization (Hifz)" },
      { name: "Pre-Hifz Teacher", description: "Specialized in preparation for Quran memorization" },
    ];
    const seeded = defaults.map(d => ({
      ...d,
      slug: d.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)+/g, "")
    }));
    await TeacherCategoryModel.insertMany(seeded);
    categories = await TeacherCategoryModel.find({}).sort({ name: 1 }).lean();
  }
  return categories;
}

export async function createTeacherCategory(data) {
  await dbConnect();
  const slug = data.slug || (data.name ? data.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)+/g, "") : "");
  const category = new TeacherCategoryModel({
    name: data.name?.trim(),
    slug,
    description: data.description?.trim() || "",
    status: data.status || "active",
  });
  await category.save();
  return category.toObject();
}

export async function updateTeacherCategory(id, data) {
  await dbConnect();
  const updatePayload = {};
  if (data.name !== undefined) {
    updatePayload.name = data.name.trim();
    updatePayload.slug = data.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)+/g, "");
  }
  if (data.description !== undefined) {
    updatePayload.description = data.description.trim();
  }
  if (data.status !== undefined) {
    updatePayload.status = data.status;
  }

  const updated = await TeacherCategoryModel.findByIdAndUpdate(
    id,
    { $set: updatePayload },
    { new: true, runValidators: true }
  ).lean();
  return updated;
}

export async function deleteTeacherCategory(id) {
  await dbConnect();
  await TeacherCategoryModel.findByIdAndDelete(id);
  return { success: true };
}

/// ─── TEACHER ASSIGNED STUDENTS & HISTORY TRACKING ────────────────────────────

/** A refused assign / unassign: the message is for the office user, `status` is the HTTP status to answer with */
export class AssignmentError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "AssignmentError";
    this.status = status;
  }
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-12-15" -> "15 Dec 2026" */
function dayLabel(key) {
  if (!key) return "an unknown date";
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/**
 * The academy day a date field of the form names ("2026-12-15", or any date string), today when it is empty.
 * Stored as midnight UTC of that day, like every assign / unassign date before it.
 */
function dayOf(value, label) {
  if (value === undefined || value === null || String(value).trim() === "") {
    const key = academyClock().dateKey;
    return { key, date: new Date(key) };
  }
  const raw = String(value).trim();
  const key = DAY_KEY.test(raw) ? raw : dateKeyOf(raw);
  if (!key || Number.isNaN(new Date(key).getTime())) throw new AssignmentError(`${label} is not a valid date.`);
  return { key, date: new Date(key) };
}

/** The open record (no unassign date) of `teacherId`, newest first */
function openEntryOf(student, teacherId) {
  return (student.teacherHistory || []).slice().reverse().find(
    (h) => h.teacher?.toString() === teacherId.toString() && !h.unassignedAt
  );
}

/**
 * Get all students currently assigned to a teacher, plus full history of past/present students.
 * A record with no unassign date of a student who has since moved on shows the date the next assignment started
 * (`inferredUnassignedAt`); a currently assigned student with no record at all gets a row with an estimated date.
 */
export async function getTeacherAssignedStudents(teacherId) {
  await dbConnect();
  const { StudentModel } = await import("@/model/student-model");
  const tidStr = teacherId.toString();
  const tid = mongoose.isValidObjectId(teacherId) ? new mongoose.Types.ObjectId(teacherId) : teacherId;

  // 1. Currently assigned students
  const assignedDocs = await StudentModel.find({ teacherId: tid })
    .populate("course", "title courseId")
    .select("fullName studentId phone email gender status course monthlyFee avatar teacherId teacherHistory createdAt classStartingDate")
    .sort({ createdAt: -1 })
    .lean();

  const assigned = assignedDocs.map(s => {
    const activeEntry = openEntryOf(s, tidStr);
    return {
      _id: s._id,
      studentId: s.studentId,
      fullName: s.fullName,
      phone: s.phone || "",
      email: s.email || "",
      gender: s.gender || "male",
      status: s.status || "active",
      course: s.course,
      monthlyFee: Number(s.monthlyFee) || 0,
      classStartingDate: s.classStartingDate || null,
      assignedAt: activeEntry?.assignedAt || s.classStartingDate || s.createdAt || null,
      estimatedAssignDate: !activeEntry?.assignedAt,
      note: activeEntry?.note || "",
      historyId: activeEntry?._id || null,
    };
  });

  // 2. Full student history records for this teacher
  const historyDocs = await StudentModel.find({ "teacherHistory.teacher": tid })
    .populate("course", "title courseId")
    .select("fullName studentId phone email gender status course monthlyFee avatar teacherId teacherHistory createdAt admissionDate classStartingDate")
    .lean();

  const studentOf = (s) => ({
    _id: s._id,
    fullName: s.fullName,
    studentId: s.studentId,
    phone: s.phone || "",
    email: s.email || "",
    gender: s.gender || "male",
    status: s.status || "active",
    course: s.course,
    monthlyFee: Number(s.monthlyFee) || 0,
    avatar: s.avatar || "",
    isCurrentlyAssigned: s.teacherId?.toString() === tidStr,
  });

  const history = [];
  for (const s of historyDocs) {
    const stintByIndex = new Map(stintsOf(s).map((st) => [st.index, st]));
    (s.teacherHistory || []).forEach((entry, index) => {
      if (entry.teacher?.toString() !== tidStr) return;
      const stint = stintByIndex.get(index);
      const inferredUnassignedAt = !entry.unassignedAt && stint?.endInferred ? stint.endKey : null;
      history.push({
        _id: entry._id || `${s._id}_${entry.assignedAt}`,
        student: studentOf(s),
        assignedAt: entry.assignedAt || s.classStartingDate || s.createdAt || null,
        estimatedAssignDate: !entry.assignedAt,
        unassignedAt: entry.unassignedAt || null,
        inferredUnassignedAt,
        note: entry.note || "",
        isActive: !entry.unassignedAt && !inferredUnassignedAt && s.teacherId?.toString() === tidStr,
      });
    });
  }

  // Assigned before the history was kept: no record, so the "Currently Assigned" list and the history still agree
  const withRecord = new Set(historyDocs.map((s) => s._id.toString()));
  for (const s of assignedDocs) {
    if (withRecord.has(s._id.toString())) continue;
    history.push({
      _id: `${s._id}_current`,
      student: studentOf(s),
      assignedAt: s.classStartingDate || s.createdAt || null,
      estimatedAssignDate: true,
      unassignedAt: null,
      inferredUnassignedAt: null,
      note: "",
      isActive: true,
    });
  }

  // Sort history: most recently unassigned or assigned first
  history.sort((a, b) => {
    const timeA = new Date(a.unassignedAt || a.inferredUnassignedAt || a.assignedAt || 0).getTime();
    const timeB = new Date(b.unassignedAt || b.inferredUnassignedAt || b.assignedAt || 0).getTime();
    return timeB - timeA;
  });

  return { assigned, history };
}

/**
 * Get available students that can be assigned to this teacher
 */
export async function getAvailableStudentsForTeacher({ teacherId, search = "" } = {}) {
  await dbConnect();
  const { StudentModel } = await import("@/model/student-model");
  const query = {};

  if (search && search.trim()) {
    const escaped = escapeRegex(search.trim());
    query.$or = [
      { fullName: { $regex: escaped, $options: "i" } },
      { studentId: { $regex: escaped, $options: "i" } },
      { phone: { $regex: escaped, $options: "i" } },
      { email: { $regex: escaped, $options: "i" } },
    ];
  } else {
    // Default to unassigned students
    query.teacherId = null;
  }

  const students = await StudentModel.find(query)
    .populate("course", "title courseId")
    .populate("teacherId", "fullName teacherId")
    .select("fullName studentId phone email status course teacherId classStartingDate createdAt")
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  return students.map(s => ({
    _id: s._id,
    fullName: s.fullName,
    studentId: s.studentId,
    phone: s.phone || "",
    email: s.email || "",
    status: s.status,
    course: s.course,
    currentTeacher: s.teacherId ? {
      _id: s.teacherId._id,
      fullName: s.teacherId.fullName,
      teacherId: s.teacherId.teacherId,
    } : null,
    isCurrentTeacherThis: s.teacherId ? (s.teacherId._id?.toString() === teacherId?.toString()) : false,
  }));
}

/** Runs `work(session)` in one transaction: the student record and the routine change together or not at all */
async function inTransaction(work) {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const result = await work(session);
    await session.commitTransaction();
    return result;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
}

/**
 * Assign a student to a teacher with date and note tracking.
 * Refused (AssignmentError) when the student is already with this teacher, the date is in the future, or the date
 * falls before the student's current / previous assignment. Moving from another teacher closes that teacher's record
 * on the same day (the move day belongs to the new teacher) and hands the routine over (see student-routine-queries).
 */
export async function assignStudentToTeacher({ teacherId, studentId, assignedAt, note = "" }) {
  await dbConnect();
  const { StudentModel } = await import("@/model/student-model");

  const tid = mongoose.isValidObjectId(teacherId) ? new mongoose.Types.ObjectId(teacherId) : teacherId;
  const sid = mongoose.isValidObjectId(studentId) ? new mongoose.Types.ObjectId(studentId) : studentId;

  const teacher = await TeacherModel.findById(tid).lean();
  if (!teacher) throw new AssignmentError("Teacher not found", 404);

  const student = await StudentModel.findById(sid);
  if (!student) throw new AssignmentError("Student not found", 404);

  const { key: assignKey, date: assignDate } = dayOf(assignedAt, "Assignment date");
  const name = student.fullName || "This student";

  if (student.teacherId && student.teacherId.toString() === teacher._id.toString()) {
    throw new AssignmentError(`${name} is already assigned to ${teacher.fullName}.`, 409);
  }
  if (assignKey > academyClock().dateKey) {
    throw new AssignmentError("The assignment date cannot be in the future.");
  }

  const prevTeacherId = student.teacherId ? student.teacherId.toString() : null;
  const prevEntry = prevTeacherId ? openEntryOf(student, prevTeacherId) : null;
  const prevStartKey = prevEntry?.assignedAt ? dateKeyOf(prevEntry.assignedAt) : null;
  if (prevStartKey && assignKey < prevStartKey) {
    throw new AssignmentError(
      `${name} has been with ${prevEntry.teacherName || "the current teacher"} since ${dayLabel(prevStartKey)}. The assignment date cannot be earlier.`
    );
  }
  // Never overlap an earlier assignment: the new one starts on or after the day the student last left a teacher
  const lastLeft = (student.teacherHistory || [])
    .filter((h) => h.unassignedAt)
    .map((h) => ({ key: dateKeyOf(h.unassignedAt), name: h.teacherName }))
    .filter((h) => h.key)
    .sort((a, b) => b.key.localeCompare(a.key))[0];
  if (lastLeft && assignKey < lastLeft.key) {
    throw new AssignmentError(
      `${name} left ${lastLeft.name || "the previous teacher"} on ${dayLabel(lastLeft.key)}. The assignment date cannot be earlier.`
    );
  }

  // The previous teacher's record ends on the move day (that day is counted for the new teacher)
  if (prevEntry) {
    prevEntry.unassignedAt = assignDate;
    prevEntry.note = prevEntry.note ? `${prevEntry.note} (Reassigned to ${teacher.fullName})` : `Reassigned to ${teacher.fullName}`;
  }

  student.teacherHistory = student.teacherHistory || [];
  student.teacherHistory.push({
    teacher: teacher._id,
    teacherName: teacher.fullName || "",
    teacherId: teacher.teacherId || "",
    assignedAt: assignDate,
    note: note || "",
  });
  student.teacherId = teacher._id;

  await inTransaction(async (session) => {
    await student.save({ session });
    await handOverRoutine(
      { studentId: student._id, fromTeacherId: prevTeacherId, toTeacherId: teacher._id, effectiveDate: assignDate },
      session
    );
  });

  return student.toObject();
}

/**
 * Unassign a student from a teacher with date and note tracking.
 * Refused (AssignmentError) when the student is not with this teacher now, or the date is in the future or before
 * the assignment date. The teacher's routine for the student is made inactive, not deleted.
 */
export async function unassignStudentFromTeacher({ teacherId, studentId, unassignedAt, note = "" }) {
  await dbConnect();
  const { StudentModel } = await import("@/model/student-model");

  const tid = mongoose.isValidObjectId(teacherId) ? new mongoose.Types.ObjectId(teacherId) : teacherId;
  const sid = mongoose.isValidObjectId(studentId) ? new mongoose.Types.ObjectId(studentId) : studentId;

  const teacher = await TeacherModel.findById(tid).lean();
  if (!teacher) throw new AssignmentError("Teacher not found", 404);

  const student = await StudentModel.findById(sid);
  if (!student) throw new AssignmentError("Student not found", 404);

  const name = student.fullName || "This student";
  if (!student.teacherId || student.teacherId.toString() !== teacher._id.toString()) {
    const now = student.teacherId
      ? await TeacherModel.findById(student.teacherId).select("fullName").lean()
      : null;
    throw new AssignmentError(
      `${name} is not assigned to ${teacher.fullName} now${now?.fullName ? ` (currently with ${now.fullName})` : ""}. Refresh the list.`,
      409
    );
  }

  const { key: unassignKey, date: unassignDate } = dayOf(unassignedAt, "Unassign date");
  if (unassignKey > academyClock().dateKey) {
    throw new AssignmentError("The unassign date cannot be in the future.");
  }

  const lastEntry = openEntryOf(student, teacher._id);
  const assignedKey = lastEntry?.assignedAt ? dateKeyOf(lastEntry.assignedAt) : null;
  if (assignedKey && unassignKey < assignedKey) {
    throw new AssignmentError(`${name} was assigned on ${dayLabel(assignedKey)}. The unassign date cannot be earlier.`);
  }

  if (lastEntry) {
    lastEntry.unassignedAt = unassignDate;
    if (note) lastEntry.note = note;
  } else {
    // Assigned before the history was kept: record the stretch with the best known start
    const known = student.classStartingDate || student.createdAt || unassignDate;
    student.teacherHistory = student.teacherHistory || [];
    student.teacherHistory.push({
      teacher: teacher._id,
      teacherName: teacher.fullName || "",
      teacherId: teacher.teacherId || "",
      assignedAt: new Date(known).getTime() > unassignDate.getTime() ? unassignDate : known,
      unassignedAt: unassignDate,
      note: note || "",
    });
  }
  student.teacherId = null;

  await inTransaction(async (session) => {
    await student.save({ session });
    await retireRoutine({ studentId: student._id, teacherId: teacher._id, effectiveDate: unassignDate }, session);
  });

  return student.toObject();
}

/**
 * Computes a teacher's performance score (0–100) by replaying timeline entries chronologically:
 * starts at 100, subtracts penaltyPoints on complaints (floor 0), and adds bonusPoints on good feedback (cap 100).
 */
export function computeTeacherPerformance(notes = []) {
  const chronological = (notes || [])
    .slice()
    .sort((a, b) => new Date(a?.createdAt || 0).getTime() - new Date(b?.createdAt || 0).getTime());

  let score = 100;
  let totalComplaints = 0;
  let totalPenalty = 0;
  let totalBonuses = 0;
  let totalBonusPoints = 0;

  for (const item of chronological) {
    if (item?.type === "complaint") {
      totalComplaints += 1;
      const pts = Number(item.penaltyPoints);
      const deduction = Number.isFinite(pts) && pts > 0 ? pts : 5;
      totalPenalty += deduction;
      score = Math.max(0, score - deduction);
    } else if (item?.type === "bonus") {
      totalBonuses += 1;
      const pts = Number(item.bonusPoints);
      const addition = Number.isFinite(pts) && pts > 0 ? pts : 5;
      totalBonusPoints += addition;
      score = Math.min(100, score + addition);
    }
  }

  return {
    performanceScore: Math.max(0, Math.min(100, Math.round(score))),
    totalComplaints,
    totalPenalty,
    totalBonuses,
    totalBonusPoints,
  };
}

/**
 * Teacher Note & Timeline queries
 */
export async function getTeacherNotes(teacherId) {
  await dbConnect();
  const mongoose = (await import("mongoose")).default;
  const TeacherNote = (await import("@/model/teacher-note-model")).default;
  await import("@/model/user-model");

  const tid = mongoose.isValidObjectId(teacherId) ? new mongoose.Types.ObjectId(teacherId) : teacherId;

  const doc = await TeacherNote.findOne({ teacherId: tid })
    .populate("note.userId", "fullName email avatar role designation department")
    .lean();

  if (!doc) {
    return {
      teacherId,
      notes: [],
      performanceScore: 100,
      totalComplaints: 0,
      totalPenalty: 0,
      totalBonuses: 0,
      totalBonusPoints: 0,
    };
  }

  const sortedNotes = (doc.note || []).slice().sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const perf = computeTeacherPerformance(sortedNotes);

  return {
    _id: doc._id,
    teacherId: doc.teacherId,
    notes: sortedNotes,
    totalNotes: sortedNotes.length,
    ...perf,
    updatedAt: doc.updatedAt,
    createdAt: doc.createdAt,
  };
}

export async function addTeacherNote({ teacherId, userId, name, type = "note", penaltyPoints, bonusPoints, createdAt }) {
  await dbConnect();
  const mongoose = (await import("mongoose")).default;
  const TeacherNote = (await import("@/model/teacher-note-model")).default;
  await import("@/model/user-model");

  const tid = mongoose.isValidObjectId(teacherId) ? new mongoose.Types.ObjectId(teacherId) : teacherId;
  const uid = mongoose.isValidObjectId(userId) ? new mongoose.Types.ObjectId(userId) : userId;

  let doc = await TeacherNote.findOne({ teacherId: tid });
  if (!doc) {
    doc = new TeacherNote({
      teacherId: tid,
      note: [],
    });
  }

  const normalizedType = type === "complaint" ? "complaint" : type === "bonus" ? "bonus" : "note";
  const parsedPenalty = Number(penaltyPoints);
  const resolvedPenalty =
    normalizedType === "complaint"
      ? (Number.isFinite(parsedPenalty) && parsedPenalty > 0 ? Math.min(100, Math.round(parsedPenalty)) : 5)
      : 0;
  const parsedBonus = Number(bonusPoints);
  const resolvedBonus =
    normalizedType === "bonus"
      ? (Number.isFinite(parsedBonus) && parsedBonus > 0 ? Math.min(100, Math.round(parsedBonus)) : 5)
      : 0;

  const newNoteItem = {
    noteCreateId: new mongoose.Types.ObjectId(),
    userId: uid,
    name: (name || "").trim(),
    type: normalizedType,
    penaltyPoints: resolvedPenalty,
    bonusPoints: resolvedBonus,
    createdAt: createdAt ? new Date(createdAt) : new Date(),
  };

  doc.note.push(newNoteItem);
  await doc.save();

  const perf = computeTeacherPerformance(doc.note);
  await TeacherModel.updateOne({ _id: tid }, { $set: { performanceScore: perf.performanceScore } });

  const populatedDoc = await TeacherNote.findById(doc._id)
    .populate("note.userId", "fullName email avatar role designation department")
    .lean();

  const createdNote = populatedDoc.note.find(
    n => n.noteCreateId?.toString() === newNoteItem.noteCreateId.toString()
  ) || populatedDoc.note[populatedDoc.note.length - 1];

  return {
    teacherId: doc.teacherId,
    note: createdNote,
    allNotes: (populatedDoc.note || []).slice().sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    ...perf,
  };
}

export async function deleteTeacherNote({ teacherId, noteId }) {
  await dbConnect();
  const mongoose = (await import("mongoose")).default;
  const TeacherNote = (await import("@/model/teacher-note-model")).default;
  await import("@/model/user-model");

  const tid = mongoose.isValidObjectId(teacherId) ? new mongoose.Types.ObjectId(teacherId) : teacherId;

  const doc = await TeacherNote.findOne({ teacherId: tid });
  if (!doc) throw new Error("Teacher notes not found");

  const target = noteId?.toString();
  const removedItem = doc.note.find((n) => n.noteCreateId?.toString() === target || n._id?.toString() === target);
  const restoredPoints =
    removedItem?.type === "complaint"
      ? (Number(removedItem.penaltyPoints) > 0 ? Number(removedItem.penaltyPoints) : 5)
      : 0;

  doc.note = doc.note.filter((n) => {
    const id1 = n.noteCreateId?.toString();
    const id2 = n._id?.toString();
    return id1 !== target && id2 !== target;
  });

  doc.markModified("note");
  await doc.save();

  const perf = computeTeacherPerformance(doc.note);
  await TeacherModel.updateOne({ _id: tid }, { $set: { performanceScore: perf.performanceScore } });

  const populatedDoc = await TeacherNote.findById(doc._id)
    .populate("note.userId", "fullName email avatar role designation department")
    .lean();

  return {
    teacherId: doc.teacherId,
    restoredPoints,
    allNotes: (populatedDoc.note || []).slice().sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    ...perf,
  };
}


