import mongoose, { Schema, type Model, type Types } from "mongoose";
import { PUSH_ROLES, type PushRole } from "@/lib/push/shared";

/**
 * One browser or phone that has agreed to receive push notifications, for one signed-in student or teacher.
 * `endpoint` is the push service's address for that device and is unique: when someone else signs in on the same
 * device the document simply changes owner, so a shared computer never keeps sending the last person's alerts.
 * `userId` is the id the login token carries (Student._id for students, Teacher._id for teachers).
 */

const PushSubscriptionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    role: { type: String, enum: PUSH_ROLES, required: true },
    endpoint: { type: String, required: true, unique: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
    expirationTime: { type: Number, default: null },
    userAgent: { type: String, default: "" },
    /** Sends that failed in a row for reasons other than "this device is gone"; the device is dropped after too many */
    failureCount: { type: Number, default: 0 },
    lastSuccessAt: { type: Date, default: null },
    lastFailureAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

// "All devices of this person": the lookup every send makes
PushSubscriptionSchema.index({ role: 1, userId: 1 });

export interface PushSubscriptionDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  role: PushRole;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  expirationTime: number | null;
  userAgent: string;
  failureCount: number;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.PushSubscription) {
  mongoose.deleteModel("PushSubscription");
}

export const PushSubscriptionModel: Model<PushSubscriptionDoc> =
  (mongoose.models.PushSubscription as Model<PushSubscriptionDoc>) ??
  mongoose.model<PushSubscriptionDoc>("PushSubscription", PushSubscriptionSchema);

export default PushSubscriptionModel;
