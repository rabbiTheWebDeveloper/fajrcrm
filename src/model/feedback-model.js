import mongoose, { Schema } from "mongoose";

// A score from 1 (poor) to 5 (excellent)
const score = { type: Number, min: 1, max: 5, default: 5 };

const feedbackSchema = new Schema(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    course: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: true,
      index: true,
    },
    teacher: {
      type: Schema.Types.ObjectId,
      ref: "Teacher",
      required: true,
      index: true,
    },
    // Overall satisfaction
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },
    // likeMost, couldImprove and issuesConcerns joined into one text, for older readers
    comments: {
      type: String,
      default: "",
    },
    teachingClarity: score,
    punctuality: score,
    subjectKnowledge: score,
    behaviorPatience: score,
    classEngagement: score,
    useOfClassTime: score,
    likeMost: { type: String, default: "", trim: true, maxlength: 1000 },
    couldImprove: { type: String, default: "", trim: true, maxlength: 1000 },
    issuesConcerns: { type: String, default: "", trim: true, maxlength: 1000 },
    recommend: { type: Boolean, default: true },
    // The Asia/Dhaka month the evaluation is for, "YYYY-MM". Older evaluations have none.
    period: { type: String, trim: true },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

feedbackSchema.index({ createdAt: -1 });
// A student's history, newest first
feedbackSchema.index({ student: 1, createdAt: -1 });
// One evaluation per student, course and month: the database refuses a second one even when two requests race
feedbackSchema.index(
  { student: 1, course: 1, period: 1 },
  { unique: true, partialFilterExpression: { period: { $type: "string" } } }
);

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.Feedback) {
  mongoose.deleteModel("Feedback");
}

export const FeedbackModel =
  mongoose.models.Feedback ?? mongoose.model("Feedback", feedbackSchema);

export default FeedbackModel;
