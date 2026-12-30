import mongoose, { Schema, type Model, type Types } from "mongoose";
import { ONBOARDING_STEP_KEYS, type OnboardingStepKey } from "@/config/teacher-onboarding";

/**
 * A teacher's progress through the dashboard onboarding checklist (one record per teacher).
 * `steps.<key>` holds when that step was first seen done; a step that has a date stays done, even if
 * the underlying data changes later (a student is unassigned, say). Written with $min so the first
 * date wins when two requests race.
 */
const stepDates = Object.fromEntries(ONBOARDING_STEP_KEYS.map((key) => [key, { type: Date }]));

const TeacherOnboardingSchema = new Schema(
  {
    teacher: { type: Schema.Types.ObjectId, ref: "Teacher", required: true, unique: true },
    steps: stepDates,
    // Set once every step is done.
    completedAt: { type: Date },
    // Set when the teacher hides the final "all done" panel.
    dismissedAt: { type: Date },
  },
  { timestamps: true, versionKey: false }
);

export interface TeacherOnboarding {
  _id: Types.ObjectId;
  teacher: Types.ObjectId;
  steps?: Partial<Record<OnboardingStepKey, Date>>;
  completedAt?: Date;
  dismissedAt?: Date;
}

if (process.env.NODE_ENV !== "production" && mongoose.models.TeacherOnboarding) {
  mongoose.deleteModel("TeacherOnboarding");
}

export const TeacherOnboardingModel: Model<TeacherOnboarding> =
  (mongoose.models.TeacherOnboarding as Model<TeacherOnboarding>) ??
  mongoose.model<TeacherOnboarding>("TeacherOnboarding", TeacherOnboardingSchema);

export default TeacherOnboardingModel;
