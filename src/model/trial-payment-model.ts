import mongoose, { Schema, type Model, type Types } from "mongoose";
import { TRIAL_CONVERSION_STATUSES, TRIAL_PAYMENT_STATUSES, type TrialConversionStatus, type TrialPaymentStatus } from "@/lib/trial/config";

/**
 * One online admission payment by a trial user (SSLCommerz): admission fee + first month's fee in one transaction.
 *
 * It is written when the person presses Pay Now, with a copy of the fees as they were then (`fees`), so a later
 * change by the office never changes a payment already started. The gateway's answer is stored only after the
 * server has checked it with SSLCommerz's validation API. `status` is the money; `conversionStatus` is the trial
 * account becoming a student, which happens once per person whatever number of callbacks arrive.
 *
 * Money received is also written to OnlinePayment (the office's Online Payment page), and on admission the two fees
 * become two separate Finance Payment records (`financePayments`), "admission-fee" and "monthly-fee".
 */
const TrialPaymentSchema = new Schema(
  {
    transactionId: { type: String, required: true, unique: true, trim: true },
    gateway: { type: String, enum: ["sslcommerz"], default: "sslcommerz" },

    trialUser: { type: Schema.Types.ObjectId, ref: "TrialUser", required: true },
    /** The trial account's own code (TRL00001) at the time */
    trialUserId: { type: String, default: "" },
    /** Who paid, as sent to the gateway */
    customer: {
      name: { type: String, default: "" },
      phone: { type: String, default: "" },
      email: { type: String, default: "" },
    },

    /** The fees when Pay Now was pressed (BDT) */
    fees: {
      admissionFee: { type: Number, required: true, min: 0 },
      monthlyFee: { type: Number, required: true, min: 0 },
      total: { type: Number, required: true, min: 0 },
      currency: { type: String, default: "BDT" },
    },
    course: { type: Schema.Types.ObjectId, ref: "Course", default: null },
    courseTitle: { type: String, default: "" },

    status: { type: String, enum: TRIAL_PAYMENT_STATUSES, default: "pending" },
    /** A short code (cancelled, failed, gateway_unavailable, amount_mismatch, risk_review) */
    failureReason: { type: String, default: "" },
    sessionKey: { type: String, default: "" },

    // ── What SSLCommerz confirmed (validation API) ──
    valId: { type: String, default: "" },
    bankTranId: { type: String, default: "" },
    cardType: { type: String, default: "" },
    cardBrand: { type: String, default: "" },
    cardIssuer: { type: String, default: "" },
    paidAmount: { type: Number, default: null },
    paidCurrency: { type: String, default: "" },
    riskLevel: { type: String, default: "" },
    riskTitle: { type: String, default: "" },
    gatewayResponse: { type: Schema.Types.Mixed, default: null },
    paidAt: { type: Date, default: null },
    /** The last time the server asked SSLCommerz about this payment itself (the result page checks at most this often) */
    lastCheckedAt: { type: Date, default: null },

    // ── The trial account becoming a student ──
    conversionStatus: { type: String, enum: TRIAL_CONVERSION_STATUSES, default: "not-started" },
    conversionStartedAt: { type: Date, default: null },
    conversionError: { type: String, default: "" },
    convertedAt: { type: Date, default: null },
    student: { type: Schema.Types.ObjectId, ref: "Student", default: null },
    studentId: { type: String, default: "" },
    /** The month the first monthly fee pays for, as Finance writes it ("January 2027") */
    billingMonth: { type: String, default: "" },
    financePayments: {
      admission: { type: Schema.Types.ObjectId, ref: "Payment", default: null },
      monthly: { type: Schema.Types.ObjectId, ref: "Payment", default: null },
    },

    /** Something the office must look at: a risky or mismatched payment, a failed admission, a second payment */
    needsReview: { type: Boolean, default: false },
    reviewNote: { type: String, default: "" },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

// One person's payments, newest first (portal offer, admin panel)
TrialPaymentSchema.index({ trialUser: 1, createdAt: -1 });
// The office's lists: by status, and what needs a look
TrialPaymentSchema.index({ status: 1, createdAt: -1 });
TrialPaymentSchema.index({ needsReview: 1, createdAt: -1 });
// "All" with a payment-date filter (a day, a range or a month)
TrialPaymentSchema.index({ createdAt: -1 });

export interface TrialPaymentDoc {
  _id: Types.ObjectId;
  transactionId: string;
  gateway: "sslcommerz";
  trialUser: Types.ObjectId;
  trialUserId: string;
  customer: { name: string; phone: string; email: string };
  fees: { admissionFee: number; monthlyFee: number; total: number; currency: string };
  course: Types.ObjectId | null;
  courseTitle: string;
  status: TrialPaymentStatus;
  failureReason: string;
  sessionKey: string;
  valId: string;
  bankTranId: string;
  cardType: string;
  cardBrand: string;
  cardIssuer: string;
  paidAmount: number | null;
  paidCurrency: string;
  riskLevel: string;
  riskTitle: string;
  gatewayResponse: Record<string, unknown> | null;
  paidAt: Date | null;
  lastCheckedAt: Date | null;
  conversionStatus: TrialConversionStatus;
  conversionStartedAt: Date | null;
  conversionError: string;
  convertedAt: Date | null;
  student: Types.ObjectId | null;
  studentId: string;
  billingMonth: string;
  financePayments: { admission: Types.ObjectId | null; monthly: Types.ObjectId | null };
  needsReview: boolean;
  reviewNote: string;
  reviewedBy: Types.ObjectId | null;
  reviewedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.TrialPayment) {
  mongoose.deleteModel("TrialPayment");
}

export const TrialPaymentModel: Model<TrialPaymentDoc> =
  (mongoose.models.TrialPayment as Model<TrialPaymentDoc>) ?? mongoose.model<TrialPaymentDoc>("TrialPayment", TrialPaymentSchema);

export default TrialPaymentModel;
