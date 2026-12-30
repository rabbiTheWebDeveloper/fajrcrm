import mongoose, { Schema, type Model, type Types } from "mongoose";
import "@/model/course-model";
import { nextSequence } from "@/model/counter-model";
import { leadPhoneKey } from "@/lib/lead-phone";
import {
  MAX_FEE,
  MAX_NOTE,
  TEACHER_PREFERENCES,
  TRIAL_GENDERS,
  TRIAL_LANGUAGES,
  TRIAL_SOURCES,
  TRIAL_USER_STATUSES,
  type TeacherPreference,
  type TrialGender,
  type TrialLanguage,
  type TrialSource,
  type TrialUserStatus,
} from "@/lib/trial/config";

/**
 * A person taking a free trial before deciding on admission. They sign in with their own account (role "trial")
 * and see the trial portal (/trial): their trials, the teachers who took them, the academy's courses and reviews.
 * The office manages them at /trial-management, and once they take admission a Student is created from this
 * account (`convertedStudent`) and the trial sign-in closes. Their trial classes are TrialSession documents.
 */
const TrialUserSchema = new Schema(
  {
    /** Human-readable ID, also accepted at sign-in: TRL00001 */
    trialUserId: { type: String, unique: true, sparse: true, trim: true },
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    guardianName: { type: String, trim: true, default: "", maxlength: 120 },
    email: { type: String, lowercase: true, trim: true, default: "", maxlength: 160 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    /** Canonical digits of `phone` (lib/lead-phone): finds the same person however the number was typed */
    phoneKey: { type: String, trim: true, default: "" },
    whatsappNumber: { type: String, trim: true, default: "", maxlength: 30 },
    password: { type: String, required: true, select: false },
    gender: { type: String, enum: TRIAL_GENDERS, default: "male" },
    age: { type: Number, min: 3, max: 90, default: null },
    country: { type: String, trim: true, default: "", maxlength: 60 },
    preferredCourse: { type: Schema.Types.ObjectId, ref: "Course", default: null },
    preferredLanguage: { type: String, enum: TRIAL_LANGUAGES, default: "" },
    preferredTeacherGender: { type: String, enum: TEACHER_PREFERENCES, default: "any" },
    source: { type: String, enum: TRIAL_SOURCES, default: "other" },
    /** The CRM lead with the same number, when there is one */
    lead: { type: Schema.Types.ObjectId, ref: "Lead", default: null },
    notes: { type: String, trim: true, default: "", maxlength: MAX_NOTE },
    avatar: { type: String, default: "" },

    status: { type: String, enum: TRIAL_USER_STATUSES, default: "active" },
    archivedAt: { type: Date, default: null },
    archivedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    archiveReason: { type: String, trim: true, default: "", maxlength: 300 },

    convertedAt: { type: Date, default: null },
    convertedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    convertedStudent: { type: Schema.Types.ObjectId, ref: "Student", default: null },
    /** "office" (the Admit button) or "online-payment" (paid from the trial portal) */
    convertedVia: { type: String, enum: ["office", "online-payment", null], default: null },

    /**
     * Admission fees the office set for this person, in BDT. null means not set: the trial portal then cannot take
     * a payment. Each online payment keeps its own copy, so changing these never changes a payment already made.
     */
    admissionFee: { type: Number, min: 0, max: MAX_FEE, default: null },
    monthlyFee: { type: Number, min: 0, max: MAX_FEE, default: null },
    feesUpdatedAt: { type: Date, default: null },
    feesUpdatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },

    /**
     * The office person who looks after this trial user. Anyone who can update trial users may assign someone while
     * nobody is in charge; after that only the person in charge can release it (unassign themselves), and nobody
     * else can change or remove it. See setTrialInCharge.
     */
    inCharge: { type: Schema.Types.ObjectId, ref: "User", default: null },
    inChargeAssignedAt: { type: Date, default: null },
    inChargeAssignedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },

    lastLogin: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    lastUpdatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, versionKey: false }
);

// The list: status tab + newest first
TrialUserSchema.index({ status: 1, createdAt: -1 });
TrialUserSchema.index({ createdAt: -1 });
// Sign-in and duplicate checks
TrialUserSchema.index({ phoneKey: 1 });
TrialUserSchema.index({ phone: 1 });
TrialUserSchema.index({ email: 1 });
TrialUserSchema.index({ fullName: 1 });
// "Mine" / "Unassigned" on the list
TrialUserSchema.index({ inCharge: 1, createdAt: -1 });
// The account made from a CRM lead (lib/trial/from-lead)
TrialUserSchema.index({ lead: 1 });

const ID_PREFIX = "TRL";

TrialUserSchema.pre("save", async function () {
  if (this.isModified("phone")) this.phoneKey = leadPhoneKey(this.phone);
  if (this.trialUserId) return;
  const seq = await nextSequence("trial-user", async () => {
    const last = await TrialUserModel.findOne({ trialUserId: { $regex: `^${ID_PREFIX}\\d+$` } })
      .sort({ trialUserId: -1 })
      .select("trialUserId")
      .lean<{ trialUserId?: string }>();
    return Number(last?.trialUserId?.slice(ID_PREFIX.length)) || 0;
  });
  this.trialUserId = `${ID_PREFIX}${String(seq).padStart(5, "0")}`;
});

export interface TrialUserDoc {
  _id: Types.ObjectId;
  trialUserId: string;
  fullName: string;
  guardianName: string;
  email: string;
  phone: string;
  phoneKey: string;
  whatsappNumber: string;
  password: string;
  gender: TrialGender;
  age: number | null;
  country: string;
  preferredCourse: Types.ObjectId | null;
  preferredLanguage: TrialLanguage;
  preferredTeacherGender: TeacherPreference;
  source: TrialSource;
  lead: Types.ObjectId | null;
  notes: string;
  avatar: string;
  status: TrialUserStatus;
  archivedAt: Date | null;
  archivedBy: Types.ObjectId | null;
  archiveReason: string;
  convertedAt: Date | null;
  convertedBy: Types.ObjectId | null;
  convertedStudent: Types.ObjectId | null;
  convertedVia: "office" | "online-payment" | null;
  admissionFee: number | null;
  monthlyFee: number | null;
  feesUpdatedAt: Date | null;
  feesUpdatedBy: Types.ObjectId | null;
  inCharge: Types.ObjectId | null;
  inChargeAssignedAt: Date | null;
  inChargeAssignedBy: Types.ObjectId | null;
  lastLogin: Date | null;
  createdBy: Types.ObjectId | null;
  lastUpdatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.TrialUser) {
  mongoose.deleteModel("TrialUser");
}

export const TrialUserModel: Model<TrialUserDoc> =
  (mongoose.models.TrialUser as Model<TrialUserDoc>) ?? mongoose.model<TrialUserDoc>("TrialUser", TrialUserSchema);

export default TrialUserModel;
