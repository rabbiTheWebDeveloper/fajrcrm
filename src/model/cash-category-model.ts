import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

/**
 * A cash book category, e.g. "Rent" (cash out) or "Training contracts" (cash in).
 * Categories with a systemKey are linked to Finance payments; they can be renamed but not deleted.
 */
const CashCategorySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    direction: { type: String, enum: ["in", "out"], required: true, index: true },
    description: { type: String, trim: true, maxlength: 200, default: "" },
    systemKey: { type: String, default: undefined },
    sortOrder: { type: Number, default: 100 },
    createdBy: {
      id: { type: String, default: "" },
      name: { type: String, default: "" },
    },
  },
  { timestamps: true, versionKey: false }
);

CashCategorySchema.index({ systemKey: 1 }, { unique: true, sparse: true });
// One name per direction, ignoring case
CashCategorySchema.index({ direction: 1, name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

export type CashCategory = InferSchemaType<typeof CashCategorySchema>;

if (process.env.NODE_ENV !== "production" && mongoose.models.CashCategory) {
  mongoose.deleteModel("CashCategory");
}

export const CashCategoryModel: Model<CashCategory> =
  (mongoose.models.CashCategory as Model<CashCategory>) ?? mongoose.model<CashCategory>("CashCategory", CashCategorySchema);

export default CashCategoryModel;
