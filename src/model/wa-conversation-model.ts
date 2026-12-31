import mongoose, { Schema, type InferSchemaType, type Model, type Types } from "mongoose"

import { inboxCategories, leadStages } from "@/config/crm"

const personSchema = new Schema(
  { user: { type: Schema.Types.ObjectId, ref: "User", required: true }, name: { type: String, required: true } },
  { _id: false }
)

/** One WhatsApp chat between one of our numbers and one person. Also the CRM's record of that person. */
const conversationSchema = new Schema(
  {
    /** Our number this chat is on. */
    instance: { type: String, required: true },
    /** Address to send to. */
    jid: { type: String, required: true },
    /**
     * Every WhatsApp address known for this person. WhatsApp uses both a phone address and a hidden "@lid"
     * address for the same person; the unique index stops them from becoming two chats.
     */
    jids: { type: [String], required: true },
    /** Digits only. Null while WhatsApp hides the number. */
    phone: { type: String, default: null },
    /** Name given by the team. Wins over the WhatsApp name. */
    name: { type: String, trim: true, default: "" },
    pushName: { type: String, trim: true, default: "" },
    /** WhatsApp's link to their photo, which works for some days. Empty when there is none to see. */
    photoUrl: { type: String, default: "" },
    /** When to ask WhatsApp for the photo again. Null: not asked yet. */
    photoNextAt: { type: Date, default: null },
    email: { type: String, trim: true, lowercase: true, default: "" },
    stage: { type: String, enum: [...leadStages, null], default: null },
    /** Which inbox it is in. Null until someone sorts it, or its number does. */
    category: { type: String, enum: [...inboxCategories, null], default: null },
    status: { type: String, enum: ["open", "closed"], default: "open" },
    assignedTo: { type: personSchema, default: null },
    lastMessage: {
      type: new Schema(
        {
          type: { type: String, required: true },
          body: { type: String, default: "" },
          direction: { type: String, enum: ["in", "out"], required: true },
          status: { type: String, default: null },
          keyId: { type: String, default: null },
          sentByName: { type: String, default: null },
        },
        { _id: false }
      ),
      default: null,
    },
    lastMessageAt: { type: Date, default: null },
    /** Customer messages nobody on the team has read. */
    unreadCount: { type: Number, default: 0 },
    /** Last teammate who read new messages here. */
    lastReadBy: {
      type: new Schema(
        {
          user: { type: Schema.Types.ObjectId, ref: "User", required: true },
          name: { type: String, required: true },
          at: { type: Date, required: true },
        },
        { _id: false }
      ),
      default: null,
    },
    /** Set once we have asked Evolution whether a hidden address belongs to this number. */
    lidCheckedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
)

conversationSchema.index({ instance: 1, jids: 1 }, { unique: true })
conversationSchema.index({ instance: 1, lastMessageAt: -1 })
conversationSchema.index({ lastMessageAt: -1, _id: -1 })
conversationSchema.index({ status: 1, lastMessageAt: -1 })
conversationSchema.index({ category: 1, status: 1, lastMessageAt: -1 })
conversationSchema.index({ "assignedTo.user": 1, lastMessageAt: -1 })
conversationSchema.index({ stage: 1, lastMessageAt: -1 })
conversationSchema.index({ unreadCount: 1, lastMessageAt: -1 })

if (process.env.NODE_ENV !== "production" && mongoose.models.WaConversation) {
  mongoose.deleteModel("WaConversation")
}

export type WaConversation = InferSchemaType<typeof conversationSchema> & { _id: Types.ObjectId }

export const WaConversationModel =
  (mongoose.models.WaConversation as Model<WaConversation>) ??
  mongoose.model<WaConversation>("WaConversation", conversationSchema, "wa_conversations")
