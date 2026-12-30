import mongoose, { Schema, type Document, type Model } from "mongoose";

export type ContactCategory =
  | "company"
  | "business_owner"
  | "person"
  | "partner"
  | "institution"
  | "other";

export type ContactStatus = "active" | "replied" | "unsubscribed" | "bounced";

export interface IEmailMarketingContact extends Document {
  name: string;
  email: string;
  company: string;
  designation: string;
  category: ContactCategory;
  phone: string;
  website: string;
  location: string;
  notes: string;
  tags: string[];
  status: ContactStatus;
  totalSent: number;
  totalReplies: number;
  lastEmailedAt?: Date | null;
  lastRepliedAt?: Date | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const emailMarketingContactSchema = new Schema<IEmailMarketingContact>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
    company: { type: String, default: "", trim: true },
    designation: { type: String, default: "", trim: true },
    category: {
      type: String,
      enum: ["company", "business_owner", "person", "partner", "institution", "other"],
      default: "company",
      index: true,
    },
    phone: { type: String, default: "", trim: true },
    website: { type: String, default: "", trim: true },
    location: { type: String, default: "", trim: true },
    notes: { type: String, default: "", trim: true },
    tags: { type: [String], default: [] },
    status: {
      type: String,
      enum: ["active", "replied", "unsubscribed", "bounced"],
      default: "active",
      index: true,
    },
    totalSent: { type: Number, default: 0 },
    totalReplies: { type: Number, default: 0 },
    lastEmailedAt: { type: Date, default: null },
    lastRepliedAt: { type: Date, default: null },
    createdBy: { type: String, default: "System Admin" },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

emailMarketingContactSchema.index({ createdAt: -1 });
emailMarketingContactSchema.index({ name: "text", email: "text", company: "text", designation: "text" });

export const EmailMarketingContactModel: Model<IEmailMarketingContact> =
  mongoose.models.EmailMarketingContact ??
  mongoose.model<IEmailMarketingContact>("EmailMarketingContact", emailMarketingContactSchema);
