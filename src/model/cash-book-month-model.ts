import mongoose, { Schema, type Model } from "mongoose";

/**
 * One document per calendar month (Bangladesh time) of the cash book: the cash in and cash out of that month, the
 * balance at its end and how many movements it holds. They are rebuilt from the ledger each time the monthly table is
 * read (see lib/accounts/monthly.ts), so Finance payments and manual entries always show up in the right month.
 */
const CashBookMonthSchema = new Schema(
  {
    month: { type: String, required: true, unique: true }, // "YYYY-MM"
    cashIn: { type: Number, default: 0 }, // BDT
    cashOut: { type: Number, default: 0 }, // BDT
    balance: { type: Number, default: 0 }, // BDT, the balance at the end of the month
    entries: { type: Number, default: 0 }, // movements in the month
  },
  { timestamps: true, versionKey: false }
);

export interface CashBookMonth {
  _id: unknown;
  month: string;
  cashIn: number;
  cashOut: number;
  balance: number;
  entries: number;
}

if (process.env.NODE_ENV !== "production" && mongoose.models.CashBookMonth) {
  mongoose.deleteModel("CashBookMonth");
}

export const CashBookMonthModel: Model<CashBookMonth> =
  (mongoose.models.CashBookMonth as Model<CashBookMonth>) ?? mongoose.model<CashBookMonth>("CashBookMonth", CashBookMonthSchema);

export default CashBookMonthModel;
