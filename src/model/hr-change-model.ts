import mongoose, { Schema } from "mongoose";
import { HR_LIMITS } from "@/lib/attendance-config";

export const HR_CHANGE_KINDS = ["attendance", "leave", "employee"] as const;
export type HrChangeKind = (typeof HR_CHANGE_KINDS)[number];

export const HR_CHANGE_ACTIONS = ["create", "update", "delete"] as const;
export type HrChangeAction = (typeof HR_CHANGE_ACTIONS)[number];

// The lasting record of what HR changed: one document per attendance day, leave entry or ID-card detail that was
// created, edited or deleted, written in the same transaction as the change itself. Nothing ever updates or removes
// these documents and they never expire. The audit log is only a 30-day convenience; this is the real trail.
export const HrChangeSchema = new Schema(
  {
    kind: { type: String, enum: HR_CHANGE_KINDS, required: true },
    // The attendance day, leave entry or user that was changed
    targetId: { type: Schema.Types.ObjectId, required: true },
    // The person the change is about (for ID-card details this is the same as targetId)
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    action: { type: String, enum: HR_CHANGE_ACTIONS, required: true },
    // Full snapshots. An attendance one includes coordinates and the IP address, so no API may ever return them.
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    reason: { type: String, trim: true, default: "", maxlength: HR_LIMITS.reasonMax },
    actor: { type: Schema.Types.ObjectId, ref: "User", required: true },
    actorName: { type: String, trim: true, default: "" },
  },
  // minimize is off so an empty check-out inside a snapshot stays in the snapshot instead of vanishing
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false, minimize: false }
);

// One person's history, newest first, and the history of one record
HrChangeSchema.index({ user: 1, createdAt: -1 });
HrChangeSchema.index({ kind: 1, targetId: 1 });

// Append-only: application code can add history but never rewrite or remove it
const APPEND_ONLY = "HR change history can only be added to.";
HrChangeSchema.pre(["updateOne", "updateMany", "replaceOne", "findOneAndUpdate", "findOneAndReplace", "findOneAndDelete", "deleteOne", "deleteMany"], function () {
  throw new Error(APPEND_ONLY);
});
HrChangeSchema.pre("save", function () {
  if (!this.isNew) throw new Error(APPEND_ONLY);
});

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.HrChange) {
  mongoose.deleteModel("HrChange");
}

export const HrChangeModel = mongoose.models.HrChange ?? mongoose.model("HrChange", HrChangeSchema);

export default HrChangeModel;
