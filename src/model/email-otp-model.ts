import mongoose, { Schema, type Model } from "mongoose";

/**
 * The pending e-mailed code for one purpose and user (_id = "<purpose>:<user id>", see lib/email-otp-store).
 * Only a keyed hash of the code is kept. The record outlives the code on purpose: it also carries the
 * resend cooldown and the send count, and expires an hour after the last send.
 */
const EmailOtpSchema = new Schema(
  {
    _id: { type: String, required: true },
    email: { type: String, required: true },
    otpHash: { type: String, required: true, select: false },
    otpExpiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0 },
    sendCount: { type: Number, default: 0 },
    lastSentAt: { type: Date, required: true },
  },
  { timestamps: true, versionKey: false }
);

EmailOtpSchema.index({ lastSentAt: 1 }, { expireAfterSeconds: 60 * 60 });

export interface EmailOtp {
  _id: string;
  email: string;
  otpHash: string;
  otpExpiresAt: Date;
  attempts: number;
  sendCount: number;
  lastSentAt: Date;
}

if (process.env.NODE_ENV !== "production" && mongoose.models.EmailOtp) {
  mongoose.deleteModel("EmailOtp");
}

export const EmailOtpModel: Model<EmailOtp> =
  (mongoose.models.EmailOtp as Model<EmailOtp>) ?? mongoose.model<EmailOtp>("EmailOtp", EmailOtpSchema);

export default EmailOtpModel;
