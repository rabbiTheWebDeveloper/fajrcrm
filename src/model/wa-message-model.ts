import mongoose, { Schema, type InferSchemaType, type Model, type Types } from "mongoose"

export const messageTypes = [
  "text",
  "image",
  "video",
  "audio",
  "document",
  "sticker",
  "location",
  "contact",
  "poll",
  "unsupported",
  "note",
] as const

export const messageStatuses = ["failed", "pending", "sent", "delivered", "read", "played"] as const

const messageSchema = new Schema(
  {
    conversation: { type: Schema.Types.ObjectId, ref: "WaConversation", required: true },
    /** Our number it was sent or received on. */
    instance: { type: String, required: true },
    /** WhatsApp's message id. Missing on internal notes and on messages still being sent. */
    keyId: { type: String },
    /** Made up by the browser that sent it, so the same message is never stored or sent twice. */
    clientId: { type: String },
    /** Address the message arrived on, needed to send a read receipt. */
    remoteJid: { type: String, default: null },
    /** "note" is internal and never sent to the customer. */
    direction: { type: String, enum: ["in", "out", "note"], required: true },
    type: { type: String, enum: messageTypes, required: true },
    body: { type: String, default: "" },
    media: {
      type: new Schema(
        {
          mimetype: { type: String, default: "" },
          fileName: { type: String, default: "" },
          size: { type: Number, default: null },
          width: { type: Number, default: null },
          height: { type: Number, default: null },
          seconds: { type: Number, default: null },
        },
        { _id: false }
      ),
      default: null,
    },
    quoted: {
      type: new Schema(
        {
          keyId: { type: String, default: null },
          type: { type: String, default: "text" },
          body: { type: String, default: "" },
        },
        { _id: false }
      ),
      default: null,
    },
    /** Reactions by side: a one-to-one chat has at most one from each. */
    reactionIn: { type: String, default: null },
    reactionOut: { type: String, default: null },
    status: { type: String, enum: [...messageStatuses, null], default: null },
    error: { type: String, default: null },
    /** Teammate who sent it from the CRM. Null when sent from the phone or another tool. */
    sentBy: {
      type: new Schema(
        { user: { type: Schema.Types.ObjectId, ref: "User", required: true }, name: { type: String, required: true } },
        { _id: false }
      ),
      default: null,
    },
    /** Teammates who read this customer message in the CRM, first read only. */
    readBy: {
      type: [
        new Schema(
          {
            user: { type: Schema.Types.ObjectId, ref: "User", required: true },
            name: { type: String, required: true },
            at: { type: Date, required: true },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    /** Customer message nobody has read yet, in the CRM or on the phone. */
    unread: { type: Boolean, default: false },
    sentAt: { type: Date, required: true },
    editedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
)

// Per number: when two of our own numbers write to each other, both have the same message id.
messageSchema.index({ instance: 1, keyId: 1 }, { unique: true, partialFilterExpression: { keyId: { $type: "string" } } })
messageSchema.index(
  { clientId: 1 },
  { unique: true, partialFilterExpression: { clientId: { $type: "string" } } }
)
messageSchema.index({ conversation: 1, sentAt: -1, _id: -1 })
messageSchema.index({ conversation: 1 }, { name: "unread_by_conversation", partialFilterExpression: { unread: true } })
messageSchema.index({ sentAt: -1, direction: 1 })
messageSchema.index({ "readBy.at": -1 })

if (process.env.NODE_ENV !== "production" && mongoose.models.WaMessage) {
  mongoose.deleteModel("WaMessage")
}

export type WaMessage = InferSchemaType<typeof messageSchema> & { _id: Types.ObjectId }

export const WaMessageModel =
  (mongoose.models.WaMessage as Model<WaMessage>) ??
  mongoose.model<WaMessage>("WaMessage", messageSchema, "wa_messages")
