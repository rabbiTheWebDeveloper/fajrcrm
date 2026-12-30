import mongoose, { Schema, type Model, type Types } from "mongoose";
import "@/model/course-model";
import "@/model/teacher-model";
import "@/model/trial-user-model";
import {
  ASSESSED_LEVELS,
  DEFAULT_TRIAL_MINUTES,
  MAX_NOTE,
  MAX_REVIEW,
  TRIAL_SESSION_STATUSES,
  type AssessedLevel,
  type TrialSessionStatus,
} from "@/lib/trial/config";

/**
 * One trial class of a trial user. The office schedules it (teacher + time) or the trial user requests one from the
 * portal and the office fills in the teacher and time. The teacher sees it in the teacher portal (/teacher/trials),
 * gets notified when it is assigned, changed or called off, and records how it went. The trial user can rate it.
 * The teacher's report and the trial user's review can each be changed for EDIT_WINDOW_MINUTES after first sending.
 */
const ReviewSchema = new Schema(
  {
    rating: { type: Number, min: 1, max: 5, required: true },
    comment: { type: String, trim: true, default: "", maxlength: MAX_REVIEW },
    /** Last saved */
    at: { type: Date, default: Date.now },
    /** First sent. The review can be changed for EDIT_WINDOW_MINUTES after this, then it is final. */
    submittedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const TrialSessionSchema = new Schema(
  {
    trialUser: { type: Schema.Types.ObjectId, ref: "TrialUser", required: true },
    teacher: { type: Schema.Types.ObjectId, ref: "Teacher", default: null },
    course: { type: Schema.Types.ObjectId, ref: "Course", default: null },
    /** When the trial takes place. Null only while it is still a request. */
    scheduledAt: { type: Date, default: null },
    /** The time the trial user asked for (portal requests) */
    preferredAt: { type: Date, default: null },
    durationMinutes: { type: Number, min: 10, max: 180, default: DEFAULT_TRIAL_MINUTES },
    meetLink: { type: String, trim: true, default: "", maxlength: 500 },
    status: { type: String, enum: TRIAL_SESSION_STATUSES, default: "scheduled" },
    createdVia: { type: String, enum: ["admin", "portal"], default: "admin" },

    requestNote: { type: String, trim: true, default: "", maxlength: MAX_NOTE },
    adminNote: { type: String, trim: true, default: "", maxlength: MAX_NOTE },

    // Filled in by the teacher after the trial
    teacherFeedback: { type: String, trim: true, default: "", maxlength: MAX_NOTE },
    assessedLevel: { type: String, enum: ASSESSED_LEVELS, default: "" },
    /**
     * When the teacher first sent their report (held or not joined). They can correct it for EDIT_WINDOW_MINUTES
     * after this. Cleared when the office changes the trial's status, so the teacher can report it afresh.
     */
    teacherReportedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },

    cancelReason: { type: String, trim: true, default: "", maxlength: 300 },
    cancelledAt: { type: Date, default: null },

    /** The trial user's rating of a completed trial */
    review: { type: ReviewSchema, default: null },

    /** Claimed by the reminder job so each trial is reminded once */
    reminderSentAt: { type: Date, default: null },
    /** The in-charge reminders already sent for this time (minutes before: 30, 20, 10), so each goes out once */
    inChargeRemindersSent: { type: [Number], default: [] },

    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    lastUpdatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, versionKey: false }
);

// A trial user's history, newest first
TrialSessionSchema.index({ trialUser: 1, createdAt: -1 });
// A teacher's trials by time, and the overlap check when scheduling
TrialSessionSchema.index({ teacher: 1, scheduledAt: -1 });
// The admin queue (requests, upcoming) and the reminder job
TrialSessionSchema.index({ status: 1, scheduledAt: 1 });
// The academy's review wall
TrialSessionSchema.index({ "review.rating": -1, "review.at": -1 });

export interface TrialSessionDoc {
  _id: Types.ObjectId;
  trialUser: Types.ObjectId;
  teacher: Types.ObjectId | null;
  course: Types.ObjectId | null;
  scheduledAt: Date | null;
  preferredAt: Date | null;
  durationMinutes: number;
  meetLink: string;
  status: TrialSessionStatus;
  createdVia: "admin" | "portal";
  requestNote: string;
  adminNote: string;
  teacherFeedback: string;
  assessedLevel: AssessedLevel;
  /** Missing (not even null) on trials saved before it existed: see teacherReportSentAt */
  teacherReportedAt?: Date | null;
  completedAt: Date | null;
  cancelReason: string;
  cancelledAt: Date | null;
  /** `submittedAt` is missing on reviews saved before it existed: `at` stands in */
  review: { rating: number; comment: string; at: Date; submittedAt?: Date } | null;
  reminderSentAt: Date | null;
  /** Missing on trials saved before it existed (treated as none sent) */
  inChargeRemindersSent?: number[];
  createdBy: Types.ObjectId | null;
  lastUpdatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.TrialSession) {
  mongoose.deleteModel("TrialSession");
}

export const TrialSessionModel: Model<TrialSessionDoc> =
  (mongoose.models.TrialSession as Model<TrialSessionDoc>) ?? mongoose.model<TrialSessionDoc>("TrialSession", TrialSessionSchema);

export default TrialSessionModel;
