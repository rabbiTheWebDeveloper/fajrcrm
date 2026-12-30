import mongoose, { Schema } from "mongoose";

/**
 * One document per participant per batch for the TOT Final Round quiz: a WhatsApp number can sit the exam once in
 * each batch. Answers are stored as { [questionId]: originalOptionIndex } so grading is independent
 * of the per-attempt shuffled display order.
 */
const totQuizAttemptSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    whatsapp: { type: String, required: true }, // normalized digits, e.g. 8801XXXXXXXXX (indexed with batchId below)
    whatsappRaw: { type: String, default: "" },

    // The batch the candidate sat in, and the question set and exam time that batch had when they started. Attempts
    // from before batches existed are given the first batch by lib/tot-quiz/setup.ts.
    batchId: { type: Schema.Types.ObjectId, ref: "TotQuizBatch", default: null },
    questionSetId: { type: Schema.Types.ObjectId, ref: "TotQuizQuestionSet", default: null, index: true },
    durationMin: { type: Number, default: 0 },

    // Secret returned to the participant's browser; required for every follow-up call
    token: { type: String, required: true, select: false },

    status: { type: String, enum: ["in-progress", "submitted"], default: "in-progress", index: true },

    // Per-attempt randomisation (question ids, and option permutation per question id)
    questionOrder: [{ type: Number }],
    optionOrder: { type: Map, of: [Number], default: {} },

    // Selected answers keyed by question id → original option index (0-3)
    answers: { type: Map, of: Number, default: {} },

    startedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    submittedAt: { type: Date, default: null },
    submitReason: { type: String, enum: ["manual", "timeout", "expired", null], default: null },
    timeTakenSec: { type: Number, default: 0 },

    // Grading (filled on submit)
    total: { type: Number, default: 0 },
    correct: { type: Number, default: 0 },
    wrong: { type: Number, default: 0 },
    unanswered: { type: Number, default: 0 },
    percentage: { type: Number, default: 0 },

    // Integrity signals
    violations: {
      tabSwitch: { type: Number, default: 0 },
      copyPaste: { type: Number, default: 0 },
      screenshot: { type: Number, default: 0 },
      contextMenu: { type: Number, default: 0 },
      devtools: { type: Number, default: 0 },
    },
    resumeCount: { type: Number, default: 0 },
    userAgent: { type: String, default: "" },
    ip: { type: String, default: "" },
  },
  { timestamps: true, versionKey: false }
);

totQuizAttemptSchema.index({ status: 1, percentage: -1, timeTakenSec: 1 });
// One attempt per WhatsApp number per batch; the same index answers "find this number" for the result lookup
totQuizAttemptSchema.index({ whatsapp: 1, batchId: 1 }, { unique: true });
// A batch's merit list
totQuizAttemptSchema.index({ batchId: 1, status: 1, correct: -1 });

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.TotQuizAttempt) {
  mongoose.deleteModel("TotQuizAttempt");
}

export const TotQuizAttemptModel =
  mongoose.models.TotQuizAttempt ?? mongoose.model("TotQuizAttempt", totQuizAttemptSchema);
