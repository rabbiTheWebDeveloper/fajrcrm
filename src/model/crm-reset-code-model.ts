import mongoose, { Schema, type InferSchemaType, type Model, type Types } from "mongoose"

/** The code that was emailed to someone who forgot their password. One per person: a new code replaces the old one. */
const resetCodeSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    codeHash: { type: String, required: true },
    /** Wrong and right tries with this code. */
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false }
)

resetCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

if (process.env.NODE_ENV !== "production" && mongoose.models.CrmResetCode) {
  mongoose.deleteModel("CrmResetCode")
}

export type CrmResetCode = InferSchemaType<typeof resetCodeSchema> & { _id: Types.ObjectId }

export const CrmResetCodeModel =
  (mongoose.models.CrmResetCode as Model<CrmResetCode>) ??
  mongoose.model<CrmResetCode>("CrmResetCode", resetCodeSchema, "crm_reset_codes")
