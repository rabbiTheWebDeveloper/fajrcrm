import mongoose, { Schema } from "mongoose";
import { APPLICATION_LIMITS, APPLICATION_STATUSES } from "@/lib/application-config";

// An E-Application: a letter an employee sends to the management, answered by an admin or super admin.
const ApplicationSchema = new Schema(
  {
    applicant: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // 1 for the applicant's first application, 2 for the next, ...
    sequence: { type: Number, required: true, min: 1 },
    // e.g. "EMP-007-003"
    referenceNumber: { type: String, required: true, unique: true, trim: true },

    // Who the applicant was when they applied
    applicantName: { type: String, required: true, trim: true },
    applicantRole: { type: String, trim: true, default: "" },
    employeeId: { type: String, trim: true, default: "" },
    designation: { type: String, trim: true, default: "" },
    department: { type: String, trim: true, default: "" },

    subject: { type: String, required: true, trim: true, maxlength: APPLICATION_LIMITS.subjectMax },
    body: { type: String, required: true, trim: true, maxlength: APPLICATION_LIMITS.bodyMax },
    mobile: { type: String, required: true, trim: true, maxlength: APPLICATION_LIMITS.mobileMax },

    status: { type: String, enum: APPLICATION_STATUSES, default: "pending" },
    feedback: { type: String, trim: true, default: "", maxlength: APPLICATION_LIMITS.feedbackMax },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    reviewedByName: { type: String, trim: true, default: "" },
    reviewedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// One running number per applicant, even when two submissions race
ApplicationSchema.index({ applicant: 1, sequence: 1 }, { unique: true });
// "My applications", newest first
ApplicationSchema.index({ applicant: 1, createdAt: -1 });
// The review inbox, by status, newest first
ApplicationSchema.index({ status: 1, createdAt: -1 });
ApplicationSchema.index({ createdAt: -1 });

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.Application) {
  mongoose.deleteModel("Application");
}

export const ApplicationModel = mongoose.models.Application ?? mongoose.model("Application", ApplicationSchema);

export default ApplicationModel;
