import mongoose, { Schema, type Model, type Types } from "mongoose";
import { OPTIONS_PER_QUESTION } from "@/lib/tot-quiz/question-import";

/**
 * A question paper for the TOT quiz: the MCQs with their answer key. Batches point at a set, so several batches can
 * sit the same paper. SERVER-ONLY data: `answer` (0 = A ... 3 = D) is never sent to a candidate's browser.
 *
 * A question keeps its `id` for life (attempts store answers by it), so ids are handed out from `nextQuestionId`
 * and never reused, even after a question is deleted.
 */
export interface TotQuestion {
  id: number;
  part: number;
  q: string;
  options: string[];
  answer: number;
}

export interface TotQuestionPart {
  no: number;
  title: string;
}

export interface TotQuizQuestionSet {
  _id: Types.ObjectId;
  /** The name the office knows the paper by */
  name: string;
  /** `name` reduced to letters and digits: what makes two names "the same" */
  slug: string;
  /** The exam heading candidates see, and the line under it */
  title: string;
  description: string;
  /** Section headings ("Topic 2: ..."), matched to a question by its `part` */
  parts: TotQuestionPart[];
  questions: TotQuestion[];
  nextQuestionId: number;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const QuestionSchema = new Schema<TotQuestion>(
  {
    id: { type: Number, required: true },
    part: { type: Number, default: 1 },
    q: { type: String, required: true, trim: true },
    options: {
      type: [String],
      required: true,
      validate: {
        validator: (options: string[]) => options.length === OPTIONS_PER_QUESTION && options.every((o) => o.trim().length > 0),
        message: `A question needs exactly ${OPTIONS_PER_QUESTION} options.`,
      },
    },
    answer: { type: Number, required: true, min: 0, max: OPTIONS_PER_QUESTION - 1 },
  },
  { _id: false }
);

const PartSchema = new Schema<TotQuestionPart>(
  {
    no: { type: Number, required: true },
    title: { type: String, default: "", trim: true },
  },
  { _id: false }
);

const TotQuizQuestionSetSchema = new Schema<TotQuizQuestionSet>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true },
    title: { type: String, default: "", trim: true },
    description: { type: String, default: "", trim: true },
    parts: { type: [PartSchema], default: [] },
    questions: { type: [QuestionSchema], default: [] },
    nextQuestionId: { type: Number, default: 1 },
    createdBy: { type: String, default: "" },
  },
  { timestamps: true, versionKey: false }
);

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.TotQuizQuestionSet) {
  mongoose.deleteModel("TotQuizQuestionSet");
}

export const TotQuizQuestionSetModel: Model<TotQuizQuestionSet> =
  (mongoose.models.TotQuizQuestionSet as Model<TotQuizQuestionSet>) ??
  mongoose.model<TotQuizQuestionSet>("TotQuizQuestionSet", TotQuizQuestionSetSchema);

export default TotQuizQuestionSetModel;
