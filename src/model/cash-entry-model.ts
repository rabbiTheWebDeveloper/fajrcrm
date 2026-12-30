import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

/**
 * A cash in or cash out entered by hand in the cash book.
 * Finance payments are not copied here; the cash book reads them live from the Payment collection.
 */
const CashEntrySchema = new Schema(
  {
    reference: { type: String, required: true, unique: true }, // RCT-1001 (cash in) / PAY-1001 (cash out)
    direction: { type: String, enum: ["in", "out"], required: true },
    // Bangladesh calendar day, stored as the instant that day starts (UTC+6)
    date: { type: Date, required: true },
    amount: { type: Number, required: true, min: 0.01 }, // BDT
    category: { type: Schema.Types.ObjectId, ref: "CashCategory", required: true, index: true },
    description: { type: String, required: true, trim: true, maxlength: 200 },
    party: { type: String, trim: true, maxlength: 100, default: "" }, // received from / paid to
    method: {
      type: String,
      enum: ["cash", "bkash", "nagad", "rocket", "bank-transfer", "card", "cheque", "other"],
      default: "cash",
    },
    notes: { type: String, trim: true, maxlength: 1000, default: "" },
    createdBy: {
      id: { type: String, default: "" },
      name: { type: String, default: "" },
    },
    updatedBy: {
      id: { type: String, default: "" },
      name: { type: String, default: "" },
    },
    // Deleted entries are kept for the record (audit logs expire after 30 days) but leave the books
    deletedAt: { type: Date, default: null },
    deletedBy: {
      id: { type: String, default: "" },
      name: { type: String, default: "" },
    },
  },
  { timestamps: true, versionKey: false }
);

CashEntrySchema.index({ deletedAt: 1, date: 1, createdAt: 1 });

export type CashEntry = InferSchemaType<typeof CashEntrySchema>;

if (process.env.NODE_ENV !== "production" && mongoose.models.CashEntry) {
  mongoose.deleteModel("CashEntry");
}

export const CashEntryModel: Model<CashEntry> =
  (mongoose.models.CashEntry as Model<CashEntry>) ?? mongoose.model<CashEntry>("CashEntry", CashEntrySchema);

export default CashEntryModel;
