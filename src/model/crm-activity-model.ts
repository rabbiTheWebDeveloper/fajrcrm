import mongoose, { Schema, type InferSchemaType, type Model, type Types } from "mongoose"

const activityTypes = [
  "auth.login",
  "auth.logout",
  "auth.reset",
  "messages.read",
  "message.sent",
  "message.failed",
  "note.added",
  "conversation.assigned",
  "conversation.moved",
  "conversation.closed",
  "conversation.reopened",
  "contact.updated",
  "lead.added",
  "team.added",
  "team.updated",
  "team.password",
  "team.removed",
  "team.signedOut",
  "whatsapp.updated",
] as const

export type ActivityType = (typeof activityTypes)[number]

/** Who did what, and when. Only ever added to. */
const activitySchema = new Schema(
  {
    type: { type: String, enum: activityTypes, required: true },
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    userName: { type: String, required: true },
    conversation: { type: Schema.Types.ObjectId, ref: "WaConversation", default: null },
    conversationName: { type: String, default: null },
    /** Number of messages, for "messages.read". */
    count: { type: Number, default: null },
    detail: { type: String, default: null },
    at: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false }
)

activitySchema.index({ at: -1, _id: -1 })
activitySchema.index({ user: 1, at: -1 })
activitySchema.index({ conversation: 1, at: -1 })

if (process.env.NODE_ENV !== "production" && mongoose.models.CrmActivity) {
  mongoose.deleteModel("CrmActivity")
}

export type CrmActivity = InferSchemaType<typeof activitySchema> & { _id: Types.ObjectId }

export const CrmActivityModel =
  (mongoose.models.CrmActivity as Model<CrmActivity>) ??
  mongoose.model<CrmActivity>("CrmActivity", activitySchema, "crm_activities")
