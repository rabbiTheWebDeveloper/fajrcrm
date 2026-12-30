import mongoose, { Schema, type Model, type Types } from "mongoose";
import { DEFAULT_DURATION_MIN, MAX_DURATION_MIN, MIN_DURATION_MIN } from "@/lib/tot-quiz/shared";

/**
 * A TOT quiz batch ("TOT-Batch-14-Women"): one group of candidates sitting one question set, with its own exam
 * time, start window and result publication. Every attempt belongs to exactly one batch, and a WhatsApp number can
 * sit the exam once per batch.
 */
export interface TotQuizBatch {
  _id: Types.ObjectId;
  name: string;
  /** `name` reduced to letters and digits; used in the exam link and to keep batch names unique */
  slug: string;
  questionSetId: Types.ObjectId;
  /** Minutes a candidate gets from the moment they start */
  durationMin: number;
  /** The exam can be started from / until these times; null means no limit on that side */
  opensAt: Date | null;
  closesAt: Date | null;
  /** Off = nobody can start the exam, whatever the times say. Results can still be looked up. */
  isActive: boolean;
  isResultPublished: boolean;
  publishedAt: Date | null;
  publishedBy: string;
  /** Admin ON/OFF toggle for TOT completion certificates for this batch */
  isCertificateEnabled: boolean;
  certificateEnabledAt: Date | null;
  certificateEnabledBy: string;
  /** When candidates are told the result will be out, e.g. "আজ সন্ধ্যা ৬:০০ টা". Empty = no time was promised. */
  resultNote: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const TotQuizBatchSchema = new Schema<TotQuizBatch>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true },
    questionSetId: { type: Schema.Types.ObjectId, ref: "TotQuizQuestionSet", required: true, index: true },
    durationMin: { type: Number, required: true, min: MIN_DURATION_MIN, max: MAX_DURATION_MIN, default: DEFAULT_DURATION_MIN },
    opensAt: { type: Date, default: null },
    closesAt: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
    isResultPublished: { type: Boolean, default: false },
    publishedAt: { type: Date, default: null },
    publishedBy: { type: String, default: "" },
    isCertificateEnabled: { type: Boolean, default: false },
    certificateEnabledAt: { type: Date, default: null },
    certificateEnabledBy: { type: String, default: "" },
    resultNote: { type: String, default: "", trim: true },
    createdBy: { type: String, default: "" },
  },
  { timestamps: true, versionKey: false }
);

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.TotQuizBatch) {
  mongoose.deleteModel("TotQuizBatch");
}

export const TotQuizBatchModel: Model<TotQuizBatch> =
  (mongoose.models.TotQuizBatch as Model<TotQuizBatch>) ?? mongoose.model<TotQuizBatch>("TotQuizBatch", TotQuizBatchSchema);

export default TotQuizBatchModel;
