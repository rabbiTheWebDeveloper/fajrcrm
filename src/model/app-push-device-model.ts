import mongoose, { Schema, type Model, type Types } from "mongoose";
import { PUSH_ROLES, type PushRole } from "@/lib/push/shared";

/**
 * One phone running the Fajr Academy app that receives push notifications, for one signed-in student or teacher.
 * `token` is the phone's Expo push token ("ExponentPushToken[...]") and is unique: when someone else signs in on the
 * same phone the document changes owner, so a shared phone never keeps getting the last person's notifications.
 * `userId` is the id the login token carries (Student._id for students, Teacher._id for teachers), as for web push.
 */

const AppPushDeviceSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    role: { type: String, enum: PUSH_ROLES, required: true },
    token: { type: String, required: true, unique: true },
    platform: { type: String, enum: ["android", "ios"], default: "android" },
    /** Sends that failed in a row for reasons other than "this phone is gone"; the phone is dropped after too many */
    failureCount: { type: Number, default: 0 },
    lastSuccessAt: { type: Date, default: null },
    lastFailureAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

AppPushDeviceSchema.index({ role: 1, userId: 1 });

export interface AppPushDeviceDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  role: PushRole;
  token: string;
  platform: "android" | "ios";
  failureCount: number;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.AppPushDevice) {
  mongoose.deleteModel("AppPushDevice");
}

export const AppPushDeviceModel: Model<AppPushDeviceDoc> =
  (mongoose.models.AppPushDevice as Model<AppPushDeviceDoc>) ??
  mongoose.model<AppPushDeviceDoc>("AppPushDevice", AppPushDeviceSchema);

export default AppPushDeviceModel;
