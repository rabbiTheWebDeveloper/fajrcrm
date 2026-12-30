import mongoose from "mongoose";
import { dbConnect } from "@/service/mongo";
import { OnlinePaymentModel } from "@/model/onlinePayment-model";
import { StudentModel } from "@/model/student-model";
import { escapeRegex } from "@/lib/utils";

const ACADEMY_OFFSET_MS = 6 * 60 * 60 * 1000; // UTC+6

export function dayBoundary(value: string | Date, endOfDay = false): Date {
  const str = String(value).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!match) {
    const d = new Date(value);
    if (endOfDay) d.setHours(23, 59, 59, 999);
    return d;
  }
  const [year, month, day] = match.slice(1).map(Number);
  const utc = endOfDay
    ? Date.UTC(year, month - 1, day, 23, 59, 59, 999)
    : Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  return new Date(utc - ACADEMY_OFFSET_MS);
}

export interface GetOnlinePaymentsOptions {
  page?: number;
  limit?: number;
  search?: string;
  purpose?: string;
  cardBrand?: string;
  channel?: string;
  startDate?: string;
  endDate?: string;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export async function getOnlinePayments(options: GetOnlinePaymentsOptions = {}) {
  await dbConnect();

  const page = Math.max(1, Number(options.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(options.limit) || 20));
  const skip = (page - 1) * limit;

  const filter: any = {};

  // Search by transactionId, name, phone, studentId, bankTranId, valId
  if (options.search && options.search.trim()) {
    const q = escapeRegex(options.search.trim());
    const rx = { $regex: q, $options: "i" };
    filter.$or = [
      { transactionId: rx },
      { name: rx },
      { phone: rx },
      { studentId: rx },
      { bankTranId: rx },
      { valId: rx },
      { cardType: rx },
      { cardBrand: rx },
      { cardIssuer: rx },
      { purpose: rx },
    ];
  }

  // Filter by Purpose
  if (options.purpose && options.purpose !== "all") {
    filter.purpose = { $regex: escapeRegex(options.purpose), $options: "i" };
  }

  // Filter by Card Brand / Payment Channel
  if (options.cardBrand && options.cardBrand !== "all") {
    filter.cardBrand = { $regex: escapeRegex(options.cardBrand), $options: "i" };
  } else if (options.channel && options.channel !== "all") {
    const ch = escapeRegex(options.channel);
    filter.$or = [
      { cardType: { $regex: ch, $options: "i" } },
      { cardBrand: { $regex: ch, $options: "i" } },
      { cardIssuer: { $regex: ch, $options: "i" } },
    ];
  }

  // Filter by Date Range (using paidAt or createdAt)
  if (options.startDate || options.endDate) {
    filter.paidAt = {};
    if (options.startDate) {
      filter.paidAt.$gte = dayBoundary(options.startDate, false);
    }
    if (options.endDate) {
      filter.paidAt.$lte = dayBoundary(options.endDate, true);
    }
  }

  const sortDirection = options.sortOrder === "asc" ? 1 : -1;
  const sortField = options.sortBy || "paidAt";
  const sortOptions: any = { [sortField]: sortDirection };
  if (sortField !== "_id") {
    sortOptions._id = -1;
  }

  // Query records and total count matching filters
  const [payments, filteredCount] = await Promise.all([
    OnlinePaymentModel.find(filter)
      .sort(sortOptions)
      .skip(skip)
      .limit(limit)
      .lean(),
    OnlinePaymentModel.countDocuments(filter),
  ]);

  // Aggregate sums:
  // 1. Filtered total amount
  const filteredSumAgg = await OnlinePaymentModel.aggregate([
    { $match: filter },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);
  const filteredTotalAmount = filteredSumAgg[0]?.total || 0;

  // 2. All-time total amount & total count
  const allTimeAgg = await OnlinePaymentModel.aggregate([
    { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
  ]);
  const allTimeTotalAmount = allTimeAgg[0]?.total || 0;
  const allTimeTotalCount = allTimeAgg[0]?.count || 0;

  // 3. Today's metrics (UTC+6)
  const now = new Date();
  const utcYear = now.getUTCFullYear();
  const utcMonth = now.getUTCMonth();
  const utcDate = now.getUTCDate();
  // Bangladesh day start in UTC
  const todayStart = new Date(Date.UTC(utcYear, utcMonth, utcDate, 0, 0, 0, 0) - ACADEMY_OFFSET_MS);
  const todayEnd = new Date(Date.UTC(utcYear, utcMonth, utcDate, 23, 59, 59, 999) - ACADEMY_OFFSET_MS);

  const todayAgg = await OnlinePaymentModel.aggregate([
    { $match: { paidAt: { $gte: todayStart, $lte: todayEnd } } },
    { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
  ]);
  const todayAmount = todayAgg[0]?.total || 0;
  const todayCount = todayAgg[0]?.count || 0;

  // 4. This month's metrics (UTC+6)
  const monthStart = new Date(Date.UTC(utcYear, utcMonth, 1, 0, 0, 0, 0) - ACADEMY_OFFSET_MS);
  const nextMonthStart = new Date(Date.UTC(utcYear, utcMonth + 1, 1, 0, 0, 0, 0) - ACADEMY_OFFSET_MS);

  const monthAgg = await OnlinePaymentModel.aggregate([
    { $match: { paidAt: { $gte: monthStart, $lt: nextMonthStart } } },
    { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
  ]);
  const thisMonthAmount = monthAgg[0]?.total || 0;
  const thisMonthCount = monthAgg[0]?.count || 0;

  // Enrich payments with linked Student details if available
  const studentIds = payments.map((p) => p.studentId).filter((id) => Boolean(id && String(id).trim()));
  const phoneNumbers = payments.map((p) => p.phone).filter((ph) => Boolean(ph && String(ph).trim()));

  const studentConditions: any[] = [];
  if (studentIds.length > 0) {
    studentConditions.push({ studentId: { $in: studentIds } });
  }
  if (phoneNumbers.length > 0) {
    studentConditions.push({ phone: { $in: phoneNumbers } });
  }

  let studentMap: Record<string, any> = {};
  if (studentConditions.length > 0) {
    const students = await StudentModel.find({ $or: studentConditions })
      .select("fullName studentId administrativeId phone email avatar monthlyDue course")
      .populate("course", "name title")
      .lean();

    students.forEach((s) => {
      if (s.studentId) studentMap[`id:${s.studentId}`] = s;
      if (s.phone) studentMap[`phone:${s.phone}`] = s;
    });
  }

  const enrichedPayments = payments.map((p) => {
    const linkedStudent =
      (p.studentId && studentMap[`id:${p.studentId}`]) ||
      (p.phone && studentMap[`phone:${p.phone}`]) ||
      null;
    return {
      ...p,
      linkedStudent,
    };
  });

  return {
    payments: enrichedPayments,
    pagination: {
      page,
      limit,
      total: filteredCount,
      totalPages: Math.ceil(filteredCount / limit) || 1,
    },
    summary: {
      filteredTotalAmount,
      filteredTotalCount: filteredCount,
      allTimeTotalAmount,
      allTimeTotalCount,
      todayAmount,
      todayCount,
      thisMonthAmount,
      thisMonthCount,
      averageTicketSize: allTimeTotalCount > 0 ? Math.round(allTimeTotalAmount / allTimeTotalCount) : 0,
    },
  };
}

export async function getOnlinePaymentById(idOrTranId: string) {
  await dbConnect();

  let query: any = { transactionId: idOrTranId };
  if (mongoose.isValidObjectId(idOrTranId)) {
    query = { $or: [{ _id: idOrTranId }, { transactionId: idOrTranId }] };
  }

  const payment = await OnlinePaymentModel.findOne(query).lean();
  if (!payment) return null;

  let linkedStudent = null;
  if (payment.studentId) {
    linkedStudent = await StudentModel.findOne({ studentId: payment.studentId })
      .select("fullName studentId administrativeId phone email avatar monthlyFee monthlyDue course")
      .populate("course", "name title")
      .lean();
  }
  if (!linkedStudent && payment.phone) {
    linkedStudent = await StudentModel.findOne({ phone: payment.phone })
      .select("fullName studentId administrativeId phone email avatar monthlyFee monthlyDue course")
      .populate("course", "name title")
      .lean();
  }

  return {
    ...payment,
    linkedStudent,
  };
}

export async function deleteOnlinePayment(idOrTranId: string) {
  await dbConnect();

  let query: any = { transactionId: idOrTranId };
  if (mongoose.isValidObjectId(idOrTranId)) {
    query = { $or: [{ _id: idOrTranId }, { transactionId: idOrTranId }] };
  }

  return OnlinePaymentModel.findOneAndDelete(query).lean();
}
