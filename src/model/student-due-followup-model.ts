import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const DUE_FOLLOWUP_CHANNELS = ["whatsapp", "phone", "sms", "email", "in-person", "other"] as const;
export type DueFollowUpChannel = (typeof DUE_FOLLOWUP_CHANNELS)[number];

export const DUE_FOLLOWUP_OUTCOMES = [
  "promised-to-pay",
  "partial-paid",
  "no-answer",
  "callback-requested",
  "disputed",
  "paid",
  "unreachable",
] as const;
export type DueFollowUpOutcome = (typeof DUE_FOLLOWUP_OUTCOMES)[number];

export const DUE_FOLLOWUP_STATUSES = ["pending", "promised", "resolved"] as const;
export type DueFollowUpStatus = (typeof DUE_FOLLOWUP_STATUSES)[number];

export interface IStudentDueFollowUp extends Document {
  student: Types.ObjectId;
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId | null;
  billingMonth: string;
  dueAmount: number;
  promisedAmount: number;
  channel: DueFollowUpChannel;
  outcome: DueFollowUpOutcome;
  status: DueFollowUpStatus;
  note: string;
  followedUpAt: Date;
  promisedPayDate?: Date | null;
  nextFollowUpDate?: Date | null;
  resolvedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Separate normalized 1-to-Many collection dedicated exclusively to Student Fee / Due Follow-Ups.
 * Kept distinct from general Student Follow-Ups (`StudentFollowUp`) for clean DB normalization and reporting.
 */
const studentDueFollowUpSchema = new Schema<IStudentDueFollowUp>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    billingMonth: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    dueAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    promisedAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    channel: {
      type: String,
      enum: DUE_FOLLOWUP_CHANNELS,
      default: "whatsapp",
      index: true,
    },
    outcome: {
      type: String,
      enum: DUE_FOLLOWUP_OUTCOMES,
      default: "promised-to-pay",
      index: true,
    },
    status: {
      type: String,
      enum: DUE_FOLLOWUP_STATUSES,
      default: "pending",
      index: true,
    },
    note: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    followedUpAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    promisedPayDate: {
      type: Date,
      default: null,
      index: true,
    },
    nextFollowUpDate: {
      type: Date,
      default: null,
      index: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

studentDueFollowUpSchema.index({ student: 1, billingMonth: 1, followedUpAt: -1 });
studentDueFollowUpSchema.index({ student: 1, status: 1, nextFollowUpDate: 1 });
studentDueFollowUpSchema.index({ status: 1, nextFollowUpDate: 1 });

if (process.env.NODE_ENV !== "production" && mongoose.models.StudentDueFollowUp) {
  mongoose.deleteModel("StudentDueFollowUp");
}

export const StudentDueFollowUpModel: Model<IStudentDueFollowUp> =
  (mongoose.models.StudentDueFollowUp as Model<IStudentDueFollowUp>) ||
  mongoose.model<IStudentDueFollowUp>("StudentDueFollowUp", studentDueFollowUpSchema);
