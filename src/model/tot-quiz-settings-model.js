import mongoose from "mongoose";

/**
 * One document (key "tot-final-round") from the time the TOT quiz had a single exam. Publishing results now
 * belongs to each batch (tot-quiz-batch-model); what this document still does is remember that the one-time move
 * to batches has been done, and which batch the old attempts were given (see lib/tot-quiz/setup.ts). The old
 * fields stay so the earlier publish state can be read during that move.
 */
const TotQuizSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: "tot-final-round",
      index: true,
    },
    title: {
      type: String,
      default: "শিক্ষকদের জন্য মৌলিক কুরআনিক জ্ঞান ও তাজবিদ — TOT Final Round",
    },
    isResultPublished: {
      type: Boolean,
      default: false,
    },
    publishedAt: {
      type: Date,
    },
    publishedBy: {
      type: String,
      default: "",
    },
    publishNotice: {
      type: String,
      default: "ফলাফল সন্ধ্যা ৬:০০ টায় প্রকাশিত হয়েছে।",
    },
    // Set once the batches, question sets and old attempts have been set up
    batchSetupAt: {
      type: Date,
      default: null,
    },
    legacyBatchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TotQuizBatch",
      default: null,
    },
    legacyQuestionSetId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TotQuizQuestionSet",
      default: null,
    },
  },
  { timestamps: true }
);

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.TotQuizSettings) {
  mongoose.deleteModel("TotQuizSettings");
}

export const TotQuizSettingsModel =
  mongoose.models.TotQuizSettings ||
  mongoose.model("TotQuizSettings", TotQuizSettingsSchema);
