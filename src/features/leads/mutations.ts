import "server-only"

import { z } from "zod"

import { ApiError } from "@/lib/api"
import { canSeeInbox } from "@/lib/inbox-access"
import { normalizePhone } from "@/lib/phone"
import { publishChange } from "@/lib/realtime"
import type { CurrentUser } from "@/lib/session"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { logActivity } from "@/service/activity"
import { addErpLead } from "@/service/erp"
import { dbConnect } from "@/service/mongo"

const id = z.string().regex(/^[a-f\d]{24}$/i)

const leadSchema = z.object({
  phone: z.string().transform((value, context) => {
    const digits = normalizePhone(value)
    if (!digits) context.addIssue({ code: "custom", message: "Enter a number like 01712345678, or with + and country code." })
    return digits ?? z.NEVER
  }),
  source: z.string().min(1, "Choose where this lead came from.").max(40),
  name: z.string().trim().max(120, "Use at most 120 characters for the name.").default(""),
  email: z.union([z.literal(""), z.email("Enter an email like name@example.com.")]).default(""),
  inChargeId: id.nullish(),
  note: z.string().trim().max(1000, "Use at most 1000 characters for the note.").default(""),
  /** The chat this lead was added from. */
  conversationId: id.nullish(),
})

export async function addLead(user: CurrentUser, input: unknown): Promise<{ created: boolean; message: string }> {
  const { phone, source, name, email, inChargeId, note, conversationId } = leadSchema.parse(input)
  await dbConnect()
  const chat = conversationId ? await WaConversationModel.findById(conversationId).select("name pushName phone stage category").lean() : null
  if (conversationId && !chat) throw new ApiError(404, "This conversation does not exist.")
  if (chat && !canSeeInbox(user, chat.category)) throw new ApiError(403, "This chat is in an inbox you can't open.")

  const { created, message, lead } = await addErpLead({
    clientNumber: `+${phone}`,
    leadSource: source,
    clientName: name,
    clientEmail: email,
    crmInChargeId: inChargeId ?? null,
    note,
    addedBy: { name: user.name, email: user.email },
  })

  const who = lead.name || lead.phone
  await logActivity({
    type: "lead.added",
    user,
    conversation: chat ? { id: String(chat._id), name: chat.name || chat.pushName || who } : undefined,
    detail: created ? `added ${who} as a lead from ${lead.sourceLabel}` : `noted that ${who} applied again`,
  })
  if (chat) {
    // So the chat also counts as a lead here. A stage someone already chose stays.
    await WaConversationModel.updateOne({ _id: chat._id, stage: null }, { $set: { stage: "new" } })
    await publishChange({ conversationIds: [String(chat._id)] })
  }
  return { created, message: created ? `${who} is now a lead` : message }
}
