import mongoose, { Schema } from "mongoose";
import { nextSequence, raiseSequence } from "@/model/counter-model";

const paymentSchema = new Schema(
  {
    transactionId: {
      type: String,
      unique: true,
      index: true,
    },
    student: {
      type: Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    course: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      index: true,
    },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "BDT" },
    type: {
      type: String,
      enum: ["admission-fee", "monthly-fee", "installment", "refund"],
      default: "monthly-fee",
      index: true,
    },
    status: {
      type: String,
      enum: ["pending", "completed", "refunded", "failed", "cancelled"],
      default: "pending",
      index: true,
    },
    paymentMethod: {
      type: String,
      enum: ["credit-card", "bank-transfer", "paypal", "cash", "mobile-banking", "other"],
      default: "other",
    },
    paymentMethodDetails: { type: String, default: "" }, // e.g. "ending in 4242"
    // The named method chosen in the Finance form ("FAJR Bkash"), from the PaymentMethod collection, with a copy of
    // its name as it was then. `paymentMethod` above holds that method's general kind, so the reports and the cash
    // book keep grouping by it. Both are empty for a payment recorded under a general kind only.
    paymentMethodRef: { type: Schema.Types.ObjectId, ref: "PaymentMethod", default: null },
    paymentMethodName: { type: String, default: "" },
    // The payer's own reference from bKash / Nagad / the bank ("BK123456789"). Not the `transactionId` above,
    // which is this system's running TXN number.
    trxId: { type: String, trim: true, default: "", index: true },
    invoiceId: { type: String, unique: true },
    mrNumber: { type: String, default: "" },
    notes: { type: String, default: "" },
    remarks: { type: String, default: "" },
    month: { type: String, default: "" },
    // One payment recorded for several months is saved as one record per month; they share this ID
    batchId: { type: String, default: "" },
    // The day the money was paid, as typed in the form. `paidAt` follows it once the payment is completed.
    paymentDate: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    dueDate: { type: Date, default: null },
    print: { type: Boolean, default: false },
    processedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    // The office account that recorded this payment, and the one that changed it last. Null when no office user
    // was involved: an online (SSLCommerz) payment, a student's own submission, a public registration, or a record
    // older than these fields. Set on the server from the sign-in cookie, never from the request body.
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    lastUpdatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

/** The highest number already used by IDs shaped like `<prefix><digits>` ("TXN-" or "INV-2026-"), or 0 when there are none. */
async function highestSerial(Model, field, prefix) {
  const [row] = await Model.aggregate([
    { $match: { [field]: { $regex: `^${prefix}[0-9]+$` } } },
    {
      $group: {
        _id: null,
        max: {
          $max: {
            // The digits after the last "-"
            $convert: { input: { $arrayElemAt: [{ $split: [`$${field}`, "-"] }, -1] }, to: "long", onError: 0, onNull: 0 },
          },
        },
      },
    },
  ]);
  return Number(row?.max) || 0;
}

/**
 * The next free ID for `field` ("TXN-1042", "INV-2026-311").
 *
 * The number comes from a counter, which is one query. Before this the newest ID was found by sorting the IDs as
 * text, and as text "TXN-999" sorts after "TXN-1000": past 999 records every new payment started again from 1000 and
 * checked each taken number with its own query, so saving a payment got slower with every payment recorded.
 */
async function allocateId(Model, field, prefix, counterKey) {
  const readHighest = () => highestSerial(Model, field, prefix);
  for (let attempt = 0; attempt < 5; attempt++) {
    const serial = await nextSequence(counterKey, readHighest);
    const candidate = `${prefix}${String(serial).padStart(3, "0")}`;
    if (!(await Model.exists({ [field]: candidate }))) return candidate;
    // An ID ahead of the counter was typed by hand or came from an import: jump past the highest one in the data
    await raiseSequence(counterKey, await readHighest());
  }
  throw new Error(`Could not generate a unique ${field}. Please try again.`);
}

// Auto-generate IDs before save
paymentSchema.pre("save", async function () {
  if (!this.transactionId) {
    this.transactionId = await allocateId(this.constructor, "transactionId", "TXN-", "payment:txn");
  }
  if (!this.invoiceId) {
    const year = new Date().getFullYear();
    this.invoiceId = await allocateId(this.constructor, "invoiceId", `INV-${year}-`, `payment:inv:${year}`);
  }
});

paymentSchema.index({ createdAt: -1 });
paymentSchema.index({ paidAt: -1 });
// The Finance list: one billing month or one status, newest first
paymentSchema.index({ month: 1, createdAt: -1 });
paymentSchema.index({ status: 1, createdAt: -1 });
// "Does this student already have a fee record for this month?"
paymentSchema.index({ student: 1, month: 1 });

if (mongoose.models.Payment) {
  delete mongoose.models.Payment;
}

export const PaymentModel = mongoose.model("Payment", paymentSchema);
