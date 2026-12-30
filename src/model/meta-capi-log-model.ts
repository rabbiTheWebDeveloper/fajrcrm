import mongoose, { Schema, type Document, type Model } from "mongoose";

export interface IMetaCapiLog extends Document {
  eventName: string;
  eventId: string;
  leadId?: mongoose.Types.ObjectId | null;
  studentId?: mongoose.Types.ObjectId | null;
  leadName: string;
  leadPhone: string;
  leadSource: string;
  value: number;
  currency: string;
  sentParameters: string[];
  emqScore: number;
  actionSource: string;
  eventSourceUrl: string;
  isTestEvent: boolean;
  testEventCode: string;
  status: "sent" | "failed";
  eventsReceived: number;
  fbtraceId: string;
  httpStatus: number;
  error: string;
  triggeredBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const metaCapiLogSchema = new Schema<IMetaCapiLog>(
  {
    eventName: { type: String, required: true, index: true },
    eventId: { type: String, required: true, index: true },
    leadId: { type: Schema.Types.ObjectId, ref: "Lead", default: null, index: true },
    studentId: { type: Schema.Types.ObjectId, ref: "Student", default: null, index: true },
    leadName: { type: String, default: "", trim: true },
    leadPhone: { type: String, default: "", trim: true },
    leadSource: { type: String, default: "", trim: true },
    value: { type: Number, default: 0 },
    currency: { type: String, default: "BDT" },
    sentParameters: { type: [String], default: [] },
    emqScore: { type: Number, default: 0 },
    actionSource: { type: String, default: "website" },
    eventSourceUrl: { type: String, default: "https://fajracademy.io/" },
    isTestEvent: { type: Boolean, default: false, index: true },
    testEventCode: { type: String, default: "" },
    status: { type: String, enum: ["sent", "failed"], required: true, index: true },
    eventsReceived: { type: Number, default: 0 },
    fbtraceId: { type: String, default: "" },
    httpStatus: { type: Number, default: 200 },
    error: { type: String, default: "" },
    triggeredBy: { type: String, default: "System" },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

metaCapiLogSchema.index({ createdAt: -1 });

export const MetaCapiLogModel: Model<IMetaCapiLog> =
  mongoose.models.MetaCapiLog ??
  mongoose.model<IMetaCapiLog>("MetaCapiLog", metaCapiLogSchema);
