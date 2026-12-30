import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

/**
 * An Android phone paired as an SMS gateway. The phone app sends queued messages from its SIM.
 * Only hashes of the pairing code and the long-lived device token are stored.
 */
const SimSchema = new Schema(
  {
    subscriptionId: { type: Number, required: true },
    slot: { type: Number, default: 0 },
    carrier: { type: String, default: "", trim: true },
    displayName: { type: String, default: "", trim: true },
  },
  { _id: false }
);

const SmsDeviceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    status: {
      type: String,
      enum: ["pending", "active", "paused", "revoked"],
      default: "pending",
      index: true,
    },
    tokenHash: { type: String, select: false },
    pairingCodeHash: { type: String, select: false },
    pairingExpiresAt: { type: Date, default: null },
    pairedAt: { type: Date, default: null },

    // Reported by the phone
    model: { type: String, default: "", trim: true },
    osVersion: { type: String, default: "", trim: true },
    appVersion: { type: String, default: "", trim: true },
    sims: { type: [SimSchema], default: [] },
    activeSimId: { type: Number, default: null },
    battery: { type: Number, min: 0, max: 100, default: null },
    charging: { type: Boolean, default: null },
    lastSeenAt: { type: Date, default: null, index: true },

    // Admin-controlled sending limits
    sendIntervalSeconds: { type: Number, default: 6, min: 2, max: 120 },
    dailyLimit: { type: Number, default: 300, min: 1, max: 5000 },

    createdBy: {
      id: { type: String, default: "" },
      name: { type: String, default: "" },
    },
  },
  { timestamps: true, versionKey: false }
);

SmsDeviceSchema.index({ tokenHash: 1 }, { unique: true, sparse: true });
SmsDeviceSchema.index({ pairingCodeHash: 1 }, { sparse: true });

export type SmsDevice = InferSchemaType<typeof SmsDeviceSchema>;

if (process.env.NODE_ENV !== "production" && mongoose.models.SmsDevice) {
  mongoose.deleteModel("SmsDevice");
}

export const SmsDeviceModel: Model<SmsDevice> =
  (mongoose.models.SmsDevice as Model<SmsDevice>) ?? mongoose.model<SmsDevice>("SmsDevice", SmsDeviceSchema);

export default SmsDeviceModel;
