import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

/**
 * One bulk send. Per-recipient progress lives in SmsMessage; counts are aggregated from there
 * so they can never drift out of sync.
 */
const SmsCampaignSchema = new Schema(
  {
    message: { type: String, required: true, maxlength: 1000 },
    total: { type: Number, required: true, min: 1 },
    teacherCount: { type: Number, default: 0 },
    customCount: { type: Number, default: 0 },
    encoding: { type: String, enum: ["GSM-7", "UCS-2"], default: "GSM-7" },
    maxSegments: { type: Number, default: 1 },
    preferredDevice: { type: Schema.Types.ObjectId, ref: "SmsDevice", default: null },
    cancelledAt: { type: Date, default: null },
    createdBy: {
      id: { type: String, default: "" },
      name: { type: String, default: "" },
    },
  },
  { timestamps: true, versionKey: false }
);

SmsCampaignSchema.index({ createdAt: -1 });

export type SmsCampaign = InferSchemaType<typeof SmsCampaignSchema>;

if (process.env.NODE_ENV !== "production" && mongoose.models.SmsCampaign) {
  mongoose.deleteModel("SmsCampaign");
}

export const SmsCampaignModel: Model<SmsCampaign> =
  (mongoose.models.SmsCampaign as Model<SmsCampaign>) ??
  mongoose.model<SmsCampaign>("SmsCampaign", SmsCampaignSchema);

export default SmsCampaignModel;
