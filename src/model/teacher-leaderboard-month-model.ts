import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

/**
 * The final teacher leaderboard of one finished month, kept as it was when the month closed. Written once, the first
 * time last month's leaderboard is opened from the 4th of the next month on, and never changed after that: a routine,
 * a class or a rating changed later cannot move an old result.
 */

const scorePartSchema = new Schema(
  {
    key: { type: String, enum: ["classes", "onTime", "feedback", "improvement"], required: true },
    max: { type: Number, required: true },
    points: { type: Number, default: null }, // null = not counted in the score
  },
  { _id: false }
);

const entrySchema = new Schema(
  {
    teacher: { type: Schema.Types.ObjectId, ref: "Teacher", required: true },
    // As they were then, so the result still reads right when a teacher leaves or is renamed
    teacherId: { type: String, default: "" },
    fullName: { type: String, default: "" },
    designation: { type: String, default: "" },
    rank: { type: Number, default: null },
    score: { type: Number, default: null },
    unrankedReason: { type: String, default: null },
    classPct: { type: Number, default: null },
    onTimePct: { type: Number, default: null },
    previousPct: { type: Number, default: null },
    students: { type: Number, default: 0 },
    doneClasses: { type: Number, default: 0 },
    dueClasses: { type: Number, default: 0 },
    countedClasses: { type: Number, default: 0 },
    timedClasses: { type: Number, default: 0 },
    onTimeClasses: { type: Number, default: 0 },
    feedbackCount: { type: Number, default: 0 },
    feedbackAverage: { type: Number, default: null },
    previousDue: { type: Number, default: 0 },
    previousCounted: { type: Number, default: 0 },
    parts: { type: [scorePartSchema], default: [] },
  },
  { _id: false }
);

const teacherLeaderboardMonthSchema = new Schema(
  {
    /** Bangladesh month, "2026-11" */
    month: { type: String, required: true, unique: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
    /** Best first, teachers without a rank last */
    entries: { type: [entrySchema], default: [] },
  },
  { timestamps: true, versionKey: false }
);

export type TeacherLeaderboardMonth = InferSchemaType<typeof teacherLeaderboardMonthSchema>;

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.TeacherLeaderboardMonth) {
  mongoose.deleteModel("TeacherLeaderboardMonth");
}

export const TeacherLeaderboardMonthModel: Model<TeacherLeaderboardMonth> =
  (mongoose.models.TeacherLeaderboardMonth as Model<TeacherLeaderboardMonth>) ??
  mongoose.model<TeacherLeaderboardMonth>("TeacherLeaderboardMonth", teacherLeaderboardMonthSchema);

export default TeacherLeaderboardMonthModel;
