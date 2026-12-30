import { dbConnect } from "@/service/mongo";
import mongoose from "mongoose";

// Helper to get Models safely
const getModels = async () => {
  await dbConnect();
  return {
    Teacher: mongoose.models.Teacher || (await import("@/model/teacher-model")).TeacherModel,
    TeacherSalary: (await import("@/model/teacherSalary-model")).TeacherSalaryModel,
    User: mongoose.models.User || (await import("@/model/user-model")).UserModel,
    PaymentInfo: mongoose.models.PaymentInfo || (await import("@/model/paymentInfo-model")).PaymentInfoModel,
  };
};

export async function getAllTeacherSalaries(month, teacherId) {
  try {
    const { TeacherSalary, User, PaymentInfo } = await getModels();
    
    let query = {};
    if (month && month !== "all") {
      query.month = month;
    }
    if (teacherId) {
      query.teacher = teacherId;
    }

    const salaries = await TeacherSalary.find(query)
      .populate("teacher", "fullName avatar email teacherId phone designation salary salaryType")
      .sort({ month: -1, createdAt: -1 })
      .lean();
      
    // Fetch Payment Info via Teacher IDs directly
    const teacherIds = salaries.map(s => s.teacher?._id).filter(Boolean);
    if (teacherIds.length > 0) {
      const paymentInfos = await PaymentInfo.find({ userId: { $in: teacherIds }, userModel: 'Teacher' }).lean();
      
      const teacherIdToPaymentInfo = {};
      paymentInfos.forEach(p => {
        teacherIdToPaymentInfo[p.userId.toString()] = p;
      });

      salaries.forEach(s => {
        if (s.teacher && s.teacher._id) {
          s.teacher.paymentInfo = teacherIdToPaymentInfo[s.teacher._id.toString()] || null;
        }
      });
    }

    // Class percentage + lock state of every unpaid salary (the calculator's progress for that month), so the office
    // sees who is under the threshold and can release the lock. One batched calculator pass per MONTH for all its
    // teachers (a handful of queries), not one full calculator per salary record.
    const { readFilteredTeachersSalarySummary } = await import("@/queries/teacher-salary-calculator-queries");
    const { isSalaryLocked } = await import("@/lib/teacher-salary-lock");
    const { academyClock } = await import("@/lib/student-dashboard-shared");
    const currentMonth = academyClock().monthKey;
    const unpaid = salaries.filter((s) => s.status !== "paid" && s.teacher?._id && /^\d{4}-\d{2}$/.test(s.month || ""));

    const teacherIdsByMonth = new Map();
    for (const s of unpaid) {
      const ids = teacherIdsByMonth.get(s.month) ?? new Set();
      ids.add(String(s.teacher._id));
      teacherIdsByMonth.set(s.month, ids);
    }
    const byMonth = new Map();
    await Promise.all(
      [...teacherIdsByMonth].map(async ([month, ids]) => {
        try {
          const { byTeacher } = await readFilteredTeachersSalarySummary(
            { _id: { $in: [...ids].map((id) => new mongoose.Types.ObjectId(id)) } },
            month
          );
          byMonth.set(month, byTeacher);
        } catch (err) {
          console.error(`Class percentage for ${month} failed:`, err);
        }
      })
    );

    for (const s of unpaid) {
      const calc = byMonth.get(s.month)?.[String(s.teacher._id)];
      s.classPercentage = calc && calc.totalClasses > 0 ? Math.round((calc.countedClasses / calc.totalClasses) * 100) : null;
      s.locked = isSalaryLocked({
        status: s.status,
        month: s.month,
        currentMonth,
        classPercentage: s.classPercentage,
        lockReleased: s.lockReleased,
      });
    }

    return { success: true, salaries };
  } catch (error) {
    console.error("Error fetching admin salaries:", error);
    return { success: false, message: error.message };
  }
}

/** Get complete salary history and financial metrics for a specific teacher */
export async function getTeacherSalaryHistory(teacherId) {
  try {
    const { Teacher, TeacherSalary, PaymentInfo } = await getModels();
    
    const teacher = await Teacher.findById(teacherId)
      .select("fullName teacherId email phone salary salaryType avatar gender status designation joinDate")
      .lean();

    if (!teacher) {
      return { success: false, message: "Teacher not found" };
    }

    const paymentInfo = await PaymentInfo.findOne({ userId: teacherId, userModel: "Teacher" }).lean();
    teacher.paymentInfo = paymentInfo || null;

    const salaries = await TeacherSalary.find({ teacher: teacherId })
      .sort({ month: -1, createdAt: -1 })
      .lean();

    let totalPaid = 0;
    let totalPending = 0;
    let totalBonus = 0;
    let totalDeduction = 0;
    let paidCount = 0;
    let pendingCount = 0;

    const formattedHistory = salaries.map((s) => {
      const calcAmount = Number(s.calculatedAmount ?? s.baseValue ?? 0);
      const bonus = Number(s.bonus ?? 0);
      const deduction = Number(s.deduction ?? 0);
      const isPaid = s.status === "paid";

      if (isPaid) {
        totalPaid += calcAmount;
        paidCount++;
      } else {
        totalPending += calcAmount;
        pendingCount++;
      }
      totalBonus += bonus;
      totalDeduction += deduction;

      return {
        ...s,
        _id: s._id.toString(),
        calculatedAmount: calcAmount,
        bonus,
        deduction,
        netPayable: calcAmount,
      };
    });

    const summary = {
      totalPaid,
      totalPending,
      totalBonus,
      totalDeduction,
      totalRecords: salaries.length,
      paidCount,
      pendingCount,
      latestMonth: salaries[0]?.month || null,
      latestStatus: salaries[0]?.status || null,
    };

    return {
      success: true,
      teacher,
      history: formattedHistory,
      summary,
    };
  } catch (error) {
    console.error("Error fetching teacher salary history:", error);
    return { success: false, message: error.message };
  }
}

export async function approveTeacherSalary(salaryId) {
  try {
    const { TeacherSalary } = await getModels();
    
    const existing = await TeacherSalary.findById(salaryId).populate("teacher", "teacherId").lean();
    if (!existing) {
      return { success: false, message: "Salary record not found." };
    }

    const datePart = (existing.month || "2026-07").replace("-", "");
    const teacherIdPart = existing.teacher?.teacherId || "TCH";
    const randomPart = Math.floor(1000 + Math.random() * 9000);
    const invoiceId = `INV-${datePart}-${teacherIdPart}-${randomPart}`.toUpperCase();

    const salary = await TeacherSalary.findByIdAndUpdate(
      salaryId,
      { 
        $set: { 
          status: "paid", 
          paidAt: new Date(),
          invoiceId: invoiceId
        } 
      },
      { new: true }
    ).populate("teacher", "fullName");
    
    return { success: true, salary };
  } catch (error) {
    console.error("Error approving salary:", error);
    return { success: false, message: error.message };
  }
}

/** Create a new salary record */
export async function createTeacherSalary(data) {
  try {
    const { TeacherSalary } = await getModels();
    
    // Check if record already exists for this teacher and month
    const existing = await TeacherSalary.findOne({ teacher: data.teacherId, month: data.month }).lean();
    if (existing) {
      return { success: false, message: `Salary record already exists for this teacher in ${data.month}.` };
    }

    // Auto-generate invoiceId if creating directly as paid
    let invoiceId = null;
    let paidAt = null;
    if (data.status === "paid") {
      const { Teacher } = await getModels();
      const teacherObj = await Teacher.findById(data.teacherId).select("teacherId").lean();
      const datePart = data.month.replace("-", "");
      const teacherIdPart = teacherObj?.teacherId || "TCH";
      const randomPart = Math.floor(1000 + Math.random() * 9000);
      invoiceId = `INV-${datePart}-${teacherIdPart}-${randomPart}`.toUpperCase();
      paidAt = new Date();
    }

    const newRecord = new TeacherSalary({
      teacher: data.teacherId,
      month: data.month,
      salaryType: data.salaryType || "monthly",
      baseValue: Number(data.baseValue || 0),
      totalStudents: Number(data.totalStudents || 0),
      totalStudentFees: Number(data.totalStudentFees || 0),
      calculatedAmount: Number(data.calculatedAmount || 0),
      bonus: Number(data.bonus || 0),
      deduction: Number(data.deduction || 0),
      status: data.status || "pending",
      paidAt,
      invoiceId,
      notes: data.notes || "",
    });

    await newRecord.save();
    
    const populated = await TeacherSalary.findById(newRecord._id)
      .populate("teacher", "fullName avatar email teacherId phone")
      .lean();

    return { success: true, salary: populated };
  } catch (error) {
    console.error("Error creating salary:", error);
    return { success: false, message: error.message };
  }
}

/** Update an existing salary record */
export async function updateTeacherSalary(salaryId, updateData) {
  try {
    const { TeacherSalary } = await getModels();
    
    const existing = await TeacherSalary.findById(salaryId).populate("teacher", "teacherId").lean();
    if (!existing) {
      return { success: false, message: "Salary record not found." };
    }

    const updates = { ...updateData };

    // Releasing a class-percentage lock stamps when the department cleared it
    if (updateData.lockReleased === true) updates.lockReleasedAt = new Date();
    else if (updateData.lockReleased === false) updates.lockReleasedAt = null;
    
    // Auto-generate invoiceId if status changes from pending to paid
    if (updateData.status === "paid" && existing.status !== "paid") {
      const datePart = (existing.month || "2026-07").replace("-", "");
      const teacherIdPart = existing.teacher?.teacherId || "TCH";
      const randomPart = Math.floor(1000 + Math.random() * 9000);
      updates.invoiceId = `INV-${datePart}-${teacherIdPart}-${randomPart}`.toUpperCase();
      updates.paidAt = new Date();
    } else if (updateData.status === "pending") {
      updates.invoiceId = null;
      updates.paidAt = null;
    }

    const updated = await TeacherSalary.findByIdAndUpdate(
      salaryId,
      { $set: updates },
      { new: true }
    ).populate("teacher", "fullName avatar email teacherId phone").lean();

    return { success: true, salary: updated };
  } catch (error) {
    console.error("Error updating salary:", error);
    return { success: false, message: error.message };
  }
}

/** Delete a salary record */
export async function deleteTeacherSalary(salaryId) {
  try {
    const { TeacherSalary } = await getModels();
    const deleted = await TeacherSalary.findByIdAndDelete(salaryId);
    if (!deleted) {
      return { success: false, message: "Salary record not found." };
    }
    return { success: true, message: "Salary record deleted successfully." };
  } catch (error) {
    console.error("Error deleting salary:", error);
    return { success: false, message: error.message };
  }
}

/** Get list of all teachers for dropdown selection */
export async function getTeachersForSalaryDropdown() {
  try {
    const { Teacher } = await getModels();
    // salary + salaryType: the Generate form starts from the teacher's own salary rule
    const teachers = await Teacher.find({}).select("_id fullName teacherId email phone salary salaryType").sort({ fullName: 1 }).lean();
    return { success: true, teachers };
  } catch (error) {
    console.error("Error fetching teachers for dropdown:", error);
    return { success: false, message: error.message };
  }
}

const SALARY_TYPES = ["monthly", "per-student-percentage", "per-student-amount"];
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function makeInvoiceId(month, teacherCode) {
  const randomPart = Math.floor(1000 + Math.random() * 9000);
  return `INV-${month.replace("-", "")}-${teacherCode || "TCH"}-${randomPart}`.toUpperCase();
}

/**
 * Bulk-create salary records from spreadsheet rows keyed by the human teacher ID (e.g. FJRT1020261038).
 * Each row: { teacherId, month, salaryAmount, bonus, deduction, status, notes }.
 * Final amount = salaryAmount + bonus - deduction. Salary type / base come from the teacher profile.
 * Returns per-row results; rows that fail validation or already exist are skipped, the rest are inserted.
 */
export async function bulkCreateTeacherSalaries(rows) {
  try {
    const { Teacher, TeacherSalary } = await getModels();

    const codes = [...new Set(rows.map((r) => String(r.teacherId || "").trim().toUpperCase()).filter(Boolean))];
    const teachers = await Teacher.find({ teacherId: { $in: codes } })
      .select("_id teacherId fullName salary salaryType")
      .lean();
    const teacherByCode = new Map(teachers.map((t) => [String(t.teacherId).toUpperCase(), t]));

    const months = [...new Set(rows.map((r) => String(r.month || "").trim()).filter((m) => MONTH_RE.test(m)))];
    const existing = await TeacherSalary.find({ teacher: { $in: teachers.map((t) => t._id) }, month: { $in: months } })
      .select("teacher month")
      .lean();
    const taken = new Set(existing.map((e) => `${e.teacher}:${e.month}`));

    const results = [];
    const docs = [];

    rows.forEach((row, idx) => {
      const rowNo = Number(row.rowNumber) || idx + 2;
      const code = String(row.teacherId || "").trim().toUpperCase();
      const month = String(row.month || "").trim();
      const fail = (message) => results.push({ row: rowNo, teacherId: code, month, success: false, message });

      if (!code) return fail("Teacher ID is empty");
      const teacher = teacherByCode.get(code);
      if (!teacher) return fail("Teacher ID not found");
      if (!MONTH_RE.test(month)) return fail("Month must be YYYY-MM");

      const salaryAmount = Number(row.salaryAmount);
      const bonus = Number(row.bonus || 0);
      const deduction = Number(row.deduction || 0);
      if (row.salaryAmount === "" || row.salaryAmount == null || !Number.isFinite(salaryAmount) || salaryAmount < 0) {
        return fail("Salary Amount must be a number of 0 or more");
      }
      if (!Number.isFinite(bonus) || bonus < 0 || !Number.isFinite(deduction) || deduction < 0) {
        return fail("Bonus and Deduction must be numbers of 0 or more");
      }

      const key = `${teacher._id}:${month}`;
      if (taken.has(key)) return fail(`Salary record already exists for ${month}`);
      taken.add(key); // also blocks duplicate rows inside the same file

      const status = String(row.status || "pending").trim().toLowerCase() === "paid" ? "paid" : "pending";
      const salaryType = SALARY_TYPES.includes(teacher.salaryType) ? teacher.salaryType : "monthly";

      docs.push({
        teacher: teacher._id,
        month,
        salaryType,
        baseValue: Number(teacher.salary || 0),
        totalStudents: Number(row.totalStudents || 0) || 0,
        totalStudentFees: Number(row.totalStudentFees || 0) || 0,
        calculatedAmount: Math.max(0, Math.round((salaryAmount + bonus - deduction) * 100) / 100),
        bonus,
        deduction,
        status,
        paidAt: status === "paid" ? new Date() : null,
        invoiceId: status === "paid" ? makeInvoiceId(month, teacher.teacherId) : null,
        notes: String(row.notes || "").trim(),
      });
      results.push({ row: rowNo, teacherId: code, month, success: true, message: `Created for ${teacher.fullName}` });
    });

    let insertedIds = [];
    if (docs.length > 0) {
      const inserted = await TeacherSalary.insertMany(docs, { ordered: false });
      insertedIds = inserted.map((d) => d._id.toString());
    }

    const created = results.filter((r) => r.success).length;
    return {
      success: true,
      data: { created, skipped: results.length - created, results: results.sort((a, b) => a.row - b.row), insertedIds },
      message: `${created} salary record(s) created, ${results.length - created} skipped`,
    };
  } catch (error) {
    console.error("Error bulk creating salaries:", error);
    return { success: false, message: error.message };
  }
}
