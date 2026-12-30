import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const FOLLOWUP_CHANNELS = ["whatsapp", "phone", "email", "zoom", "in-person", "other"] as const;
export type FollowUpChannel = (typeof FOLLOWUP_CHANNELS)[number];

export const FOLLOWUP_CATEGORIES = [
  "general",
  "fee-reminder",
  "attendance",
  "academic",
  "parent-feedback",
  "retention",
  "complaint",
  "other",
] as const;
export type FollowUpCategory = (typeof FOLLOWUP_CATEGORIES)[number];

export const FOLLOWUP_OUTCOMES = [
  "connected",
  "no-answer",
  "callback-requested",
  "promised-to-pay",
  "issue-resolved",
  "escalated",
  "note-only",
] as const;
export type FollowUpOutcome = (typeof FOLLOWUP_OUTCOMES)[number];

export const FOLLOWUP_STATUSES = ["open", "scheduled", "completed"] as const;
export type FollowUpStatus = (typeof FOLLOWUP_STATUSES)[number];

export interface IStudentFollowUp extends Document {
  student: Types.ObjectId;
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId | null;
  channel: FollowUpChannel;
  category: FollowUpCategory;
  outcome: FollowUpOutcome;
  status: FollowUpStatus;
  summary: string;
  followedUpAt: Date;
  nextFollowUpDate?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Normalized 1-to-Many collection for Student Follow-Up History.
 * References `Student` and `User` by ObjectId instead of embedding unbounded arrays in `Student`.
 */
const studentFollowUpSchema = new Schema<IStudentFollowUp>(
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
    channel: {
      type: String,
      enum: FOLLOWUP_CHANNELS,
      default: "whatsapp",
      index: true,
    },
    category: {
      type: String,
      enum: FOLLOWUP_CATEGORIES,
      default: "general",
      index: true,
    },
    outcome: {
      type: String,
      enum: FOLLOWUP_OUTCOMES,
      default: "connected",
      index: true,
    },
    status: {
      type: String,
      enum: FOLLOWUP_STATUSES,
      default: "completed",
      index: true,
    },
    summary: {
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
    nextFollowUpDate: {
      type: Date,
      default: null,
      index: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

studentFollowUpSchema.index({ student: 1, followedUpAt: -1, createdAt: -1 });
studentFollowUpSchema.index({ student: 1, status: 1, nextFollowUpDate: 1 });

if (process.env.NODE_ENV !== "production" && mongoose.models.StudentFollowUp) {
  mongoose.deleteModel("StudentFollowUp");
}

export const StudentFollowUpModel: Model<IStudentFollowUp> =
  (mongoose.models.StudentFollowUp as Model<IStudentFollowUp>) ||
  mongoose.model<IStudentFollowUp>("StudentFollowUp", studentFollowUpSchema);
