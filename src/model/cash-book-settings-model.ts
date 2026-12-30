import mongoose, { Schema, type Model } from "mongoose";

/**
 * Single settings document (_id "default") for the cash book.
 * Nothing dated before startDay counts towards balances, so years of old Finance payments
 * don't inflate the balance. The balance starts at 0 on startDay; there is no opening balance to enter.
 * The sequences number manual entries (RCT-1001, PAY-1001).
 * The PIN fields lock every Accounts page; bumping pinVersion invalidates every unlock token.
 */
const CashBookSettingsSchema = new Schema(
  {
    _id: { type: String, default: "default" },
    startDay: { type: String, required: true }, // "YYYY-MM-DD", Bangladesh calendar day
    confirmedAt: { type: Date, default: null },
    receiptSeq: { type: Number, default: 1000 },
    paymentSeq: { type: Number, default: 1000 },
    updatedBy: {
      id: { type: String, default: "" },
      name: { type: String, default: "" },
    },
    // Accounts PIN lock (set by a super admin)
    pinHash: { type: String, default: null, select: false }, // bcrypt; null = no PIN
    pinVersion: { type: Number, default: 0 },
    relockMinutes: { type: Number, default: 0 }, // 0 = ask on every Accounts page
    pinUpdatedAt: { type: Date, default: null },
    pinUpdatedBy: {
      id: { type: String, default: "" },
      name: { type: String, default: "" },
    },
  },
  { timestamps: true, versionKey: false }
);

export interface CashBookSettings {
  _id: string;
  startDay: string;
  confirmedAt: Date | null;
  receiptSeq: number;
  paymentSeq: number;
  updatedBy?: { id: string; name: string };
  pinHash?: string | null;
  pinVersion?: number;
  relockMinutes?: number;
  pinUpdatedAt?: Date | null;
  pinUpdatedBy?: { id: string; name: string };
}

if (process.env.NODE_ENV !== "production" && mongoose.models.CashBookSettings) {
  mongoose.deleteModel("CashBookSettings");
}

export const CashBookSettingsModel: Model<CashBookSettings> =
  (mongoose.models.CashBookSettings as Model<CashBookSettings>) ??
  mongoose.model<CashBookSettings>("CashBookSettings", CashBookSettingsSchema);

export default CashBookSettingsModel;
