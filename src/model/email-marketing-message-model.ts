import mongoose, { Schema, type Document, type Model } from "mongoose";
import type { ContactCategory } from "./email-marketing-contact-model";

export type MarketingMessageDirection = "outbound" | "inbound";
export type MarketingMessageStatus = "sent" | "failed" | "received";

export interface IEmailMarketingMessage extends Document {
  threadId: string;
  direction: MarketingMessageDirection;
  contactId?: mongoose.Types.ObjectId | null;
  recipientEmail: string;
  recipientName: string;
  companyName: string;
  recipientCategory: ContactCategory;
  fromEmail: string;
  fromName: string;
  toEmail: string;
  ccEmails: string[];
  subject: string;
  normalizedSubject: string;
  htmlBody: string;
  textBody: string;
  snippet: string;
  templateKey: string;
  campaignName: string;
  messageId?: string;
  inReplyTo?: string;
  references: string[];
  imapUid?: number | null;
  matchedOutreach: boolean;
  status: MarketingMessageStatus;
  error?: string;
  isRead: boolean;
  sentBy: string;
  sentById?: string;
  sentAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const emailMarketingMessageSchema = new Schema<IEmailMarketingMessage>(
  {
    threadId: { type: String, required: true, index: true },
    direction: {
      type: String,
      enum: ["outbound", "inbound"],
      required: true,
      index: true,
    },
    contactId: {
      type: Schema.Types.ObjectId,
      ref: "EmailMarketingContact",
      default: null,
      index: true,
    },
    recipientEmail: { type: String, required: true, trim: true, lowercase: true, index: true },
    recipientName: { type: String, default: "", trim: true },
    companyName: { type: String, default: "", trim: true },
    recipientCategory: {
      type: String,
      enum: ["company", "business_owner", "person", "partner", "institution", "other"],
      default: "company",
    },
    fromEmail: { type: String, required: true, trim: true, lowercase: true },
    fromName: { type: String, default: "", trim: true },
    toEmail: { type: String, required: true, trim: true, lowercase: true },
    ccEmails: { type: [String], default: [] },
    subject: { type: String, required: true, trim: true },
    normalizedSubject: { type: String, default: "", trim: true, lowercase: true, index: true },
    htmlBody: { type: String, default: "" },
    textBody: { type: String, default: "" },
    snippet: { type: String, default: "" },
    templateKey: { type: String, default: "custom" },
    campaignName: { type: String, default: "", trim: true, index: true },
    messageId: { type: String, trim: true, sparse: true, unique: true },
    inReplyTo: { type: String, default: "", trim: true, index: true },
    references: { type: [String], default: [] },
    imapUid: { type: Number, default: null, index: true },
    matchedOutreach: { type: Boolean, default: true, index: true },
    status: {
      type: String,
      enum: ["sent", "failed", "received"],
      default: "sent",
      index: true,
    },
    error: { type: String, default: "" },
    isRead: { type: Boolean, default: true, index: true },
    sentBy: { type: String, default: "System Admin" },
    sentById: { type: String, default: "" },
    sentAt: { type: Date, default: Date.now, index: true },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

emailMarketingMessageSchema.index({ threadId: 1, sentAt: 1 });
emailMarketingMessageSchema.index({ direction: 1, sentAt: -1 });
emailMarketingMessageSchema.index({ direction: 1, isRead: 1 });
emailMarketingMessageSchema.index({ recipientEmail: 1, sentAt: -1 });

export const EmailMarketingMessageModel: Model<IEmailMarketingMessage> =
  mongoose.models.EmailMarketingMessage ??
  mongoose.model<IEmailMarketingMessage>("EmailMarketingMessage", emailMarketingMessageSchema);
