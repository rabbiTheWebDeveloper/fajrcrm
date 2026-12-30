// The named payment methods the Finance "Payment Record" form offers ("FAJR Bkash", "FAJR Nagad", "City Bank").
// A super admin creates them; a payment keeps the chosen one's ID and a copy of its name, so deleting or switching
// off a method never changes how an old payment reads.
import mongoose, { Schema, type Model, type Types } from "mongoose";
import { PAYMENT_METHODS, type PaymentMethod as PaymentMethodKind } from "@/lib/finance-shared";

export interface PaymentMethodDoc {
  _id: Types.ObjectId;
  name: string;
  /** The general kind this method counts as in the reports and the cash book (Payment.paymentMethod) */
  category: PaymentMethodKind;
  /** The receiving account or wallet number, if the office wants it on record */
  accountNumber: string;
  /** Switched-off methods stay on old payments but are no longer offered for new ones */
  isActive: boolean;
  createdBy: Types.ObjectId | null;
  lastUpdatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentMethodSchema = new Schema<PaymentMethodDoc>(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    category: { type: String, enum: PAYMENT_METHODS, default: "mobile-banking" },
    accountNumber: { type: String, trim: true, default: "", maxlength: 40 },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    lastUpdatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// One method per name, whatever the capitals ("FAJR Bkash" = "fajr bkash")
PaymentMethodSchema.index({ name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });
// The form's list: active methods first, by name
PaymentMethodSchema.index({ isActive: -1, name: 1 });

// Hot reload cleanup for dev environment
if (process.env.NODE_ENV !== "production" && mongoose.models.PaymentMethod) {
  mongoose.deleteModel("PaymentMethod");
}

export const PaymentMethodModel: Model<PaymentMethodDoc> =
  (mongoose.models.PaymentMethod as Model<PaymentMethodDoc>) ?? mongoose.model<PaymentMethodDoc>("PaymentMethod", PaymentMethodSchema);

export default PaymentMethodModel;
