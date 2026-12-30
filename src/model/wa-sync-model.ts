import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose"

/** One document per WhatsApp instance: connection state, sync progress and settings. */
const syncSchema = new Schema(
  {
    _id: { type: String, required: true },
    state: { type: String, enum: ["open", "connecting", "close", "unreachable", "unknown"], default: "unknown" },
    stateAt: { type: Date, default: null },
    /** Last webhook call received. Tells whether live delivery works. */
    lastWebhookAt: { type: Date, default: null },
    /** Pull of recent messages: when it last ran, and up to which message time. */
    pulledAt: { type: Date, default: null },
    pulledUntil: { type: Date, default: null },
    /** Tell customers when their message was read (blue ticks). */
    sendReadReceipts: { type: Boolean, default: true },
    importedAt: { type: Date, default: null },
    importedMessages: { type: Number, default: 0 },
  },
  { versionKey: false }
)

if (process.env.NODE_ENV !== "production" && mongoose.models.WaSync) {
  mongoose.deleteModel("WaSync")
}

export type WaSync = InferSchemaType<typeof syncSchema>

export const WaSyncModel =
  (mongoose.models.WaSync as Model<WaSync>) ?? mongoose.model<WaSync>("WaSync", syncSchema, "wa_sync")
