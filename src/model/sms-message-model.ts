import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

/**
 * A single SMS to one recipient.
 *
 * Lifecycle: queued → sending (claimed by a phone) → sent → delivered
 *            queued → cancelled (admin)        sending → failed (phone error or no report in time)
 */
export const SMS_STATUSES = ["queued", "sending", "sent", "delivered", "failed", "cancelled"] as const;
export type SmsStatus = (typeof SMS_STATUSES)[number];

const SmsMessageSchema = new Schema(
  {
    campaign: { type: Schema.Types.ObjectId, ref: "SmsCampaign", required: true },
    to: { type: String, required: true, trim: true },
    recipientName: { type: String, default: "", trim: true },
    recipientType: { type: String, enum: ["teacher", "custom"], required: true },
    recipientRef: { type: Schema.Types.ObjectId, default: null },
    body: { type: String, required: true, maxlength: 1100 },
    segments: { type: Number, default: 1 },

    status: { type: String, enum: SMS_STATUSES, default: "queued" },
    preferredDevice: { type: Schema.Types.ObjectId, ref: "SmsDevice", default: null },
    device: { type: Schema.Types.ObjectId, ref: "SmsDevice", default: null },
    attempts: { type: Number, default: 0 },
    error: { type: String, default: "" },

    claimedAt: { type: Date, default: null },
    leaseUntil: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    failedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

// Phone claims the oldest queued message it may send
SmsMessageSchema.index({ status: 1, preferredDevice: 1, createdAt: 1 });
// Campaign progress and per-campaign message lists
SmsMessageSchema.index({ campaign: 1, status: 1 });
SmsMessageSchema.index({ campaign: 1, createdAt: 1 });
// Daily limits and "sent today" stats
SmsMessageSchema.index({ device: 1, sentAt: -1 });
SmsMessageSchema.index({ status: 1, sentAt: -1 });
// Expiring stale claims
SmsMessageSchema.index({ status: 1, leaseUntil: 1 });

export type SmsMessage = InferSchemaType<typeof SmsMessageSchema>;

if (process.env.NODE_ENV !== "production" && mongoose.models.SmsMessage) {
  mongoose.deleteModel("SmsMessage");
}

export const SmsMessageModel: Model<SmsMessage> =
  (mongoose.models.SmsMessage as Model<SmsMessage>) ??
  mongoose.model<SmsMessage>("SmsMessage", SmsMessageSchema);

export default SmsMessageModel;
