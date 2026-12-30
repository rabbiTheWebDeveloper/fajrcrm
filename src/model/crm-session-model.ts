import mongoose, { Schema, type InferSchemaType, type Model, type Types } from "mongoose"

const sessionSchema = new Schema(
  {
    /** SHA-256 of the cookie value, so a database leak does not leak logins. */
    tokenHash: { type: String, required: true, unique: true },
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    ip: { type: String, default: "" },
    userAgent: { type: String, default: "" },
    lastSeenAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
)

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

if (process.env.NODE_ENV !== "production" && mongoose.models.CrmSession) {
  mongoose.deleteModel("CrmSession")
}

export type CrmSession = InferSchemaType<typeof sessionSchema> & { _id: Types.ObjectId }

export const CrmSessionModel =
  (mongoose.models.CrmSession as Model<CrmSession>) ??
  mongoose.model<CrmSession>("CrmSession", sessionSchema, "crm_sessions")
