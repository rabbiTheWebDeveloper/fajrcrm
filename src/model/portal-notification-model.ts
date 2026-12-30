import mongoose, { Schema, type Model, type Types } from "mongoose";
import { NOTIFICATION_CATEGORIES, PUSH_ROLES, type NotificationCategory, type PushRole } from "@/lib/push/shared";

/**
 * A student's or teacher's own notification inbox: one document per person per notification (the bell in the portal
 * header lists them, push sends the same text to their devices). It is deliberately separate from the older
 * `Notification` collection, which holds staff task alerts and must never reach the student or teacher portals.
 * Documents expire by themselves (`expiresAt`).
 */

const PortalNotificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    role: { type: String, enum: PUSH_ROLES, required: true },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    body: { type: String, default: "", trim: true, maxlength: 400 },
    /** Where tapping it goes: a path inside the portal, always starting with a single "/" */
    url: { type: String, default: "/" },
    category: { type: String, enum: NOTIFICATION_CATEGORIES, default: "system" },
    readAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

// The bell's list (newest first) and its unread count
PortalNotificationSchema.index({ role: 1, userId: 1, createdAt: -1 });
PortalNotificationSchema.index({ role: 1, userId: 1, readAt: 1 });
// MongoDB removes a document once its expiresAt has passed
PortalNotificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export interface PortalNotificationDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  role: PushRole;
  title: string;
  body: string;
  url: string;
  category: NotificationCategory;
  readAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
}

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.PortalNotification) {
  mongoose.deleteModel("PortalNotification");
}

export const PortalNotificationModel: Model<PortalNotificationDoc> =
  (mongoose.models.PortalNotification as Model<PortalNotificationDoc>) ??
  mongoose.model<PortalNotificationDoc>("PortalNotification", PortalNotificationSchema);

export default PortalNotificationModel;
