import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose"

import { inboxCategories } from "@/config/crm"

/** One document per WhatsApp number (an Evolution instance): name, token, connection state, sync progress, settings. */
const syncSchema = new Schema(
  {
    /** Evolution's instance name. Chats and messages point to it with `instance`. */
    _id: { type: String, required: true },
    /** What the team calls this number, like "Admissions". */
    label: { type: String, trim: true, default: "" },
    /** Instance token, encrypted. Empty for the number from .env, which uses EVOLUTION_API_KEY. */
    token: { type: String, default: null },
    /** Created from the CRM, so removing it here also deletes it on the WhatsApp server. */
    managed: { type: Boolean, default: false },
    addedAt: { type: Date, default: Date.now },
    /** Set when taken out of the CRM. Its chats stay readable. */
    removedAt: { type: Date, default: null },
    state: { type: String, enum: ["open", "connecting", "close", "unreachable", "unknown"], default: "unknown" },
    stateAt: { type: Date, default: null },
    /** Last webhook call received. Tells whether live delivery works. */
    lastWebhookAt: { type: Date, default: null },
    /** Pull of recent messages: when it last ran, and up to which message time. */
    pulledAt: { type: Date, default: null },
    pulledUntil: { type: Date, default: null },
    /** When to take over names and photos from the WhatsApp server again. */
    contactsNextAt: { type: Date, default: null },
    /** Tell customers when their message was read (blue ticks). */
    sendReadReceipts: { type: Boolean, default: true },
    /** Inbox that new chats on this number start in. */
    category: { type: String, enum: [...inboxCategories, null], default: null },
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
