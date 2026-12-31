import "server-only"

import type { Types } from "mongoose"

import { CrmActivityModel } from "@/model/crm-activity-model"
import { WaConversationModel, type WaConversation } from "@/model/wa-conversation-model"
import { WaMessageModel, type WaMessage } from "@/model/wa-message-model"

import { findNumber } from "./numbers"
import { isPhoneJid, type ParsedMessage } from "./parse"

export const isDuplicateKey = (error: unknown) => (error as { code?: number })?.code === 11000

type Person = { jids: Set<string>; pushName: string; pushNameAt: number }

/** Groups addresses that belong to the same person within one batch. */
function groupPeople(messages: ParsedMessage[]): Person[] {
  const byJid = new Map<string, Person>()
  for (const message of messages) {
    const jids = message.altJid ? [message.jid, message.altJid] : [message.jid]
    const known = [...new Set(jids.map((jid) => byJid.get(jid)).filter((person) => person !== undefined))]
    const person = known[0] ?? { jids: new Set<string>(), pushName: "", pushNameAt: 0 }
    for (const other of known.slice(1)) {
      other.jids.forEach((jid) => person.jids.add(jid))
      if (other.pushNameAt > person.pushNameAt) Object.assign(person, { pushName: other.pushName, pushNameAt: other.pushNameAt })
    }
    jids.forEach((jid) => person.jids.add(jid))
    person.jids.forEach((jid) => byJid.set(jid, person))

    if (message.pushName && message.sentAt.getTime() >= person.pushNameAt) {
      person.pushName = message.pushName
      person.pushNameAt = message.sentAt.getTime()
    }
  }
  return [...new Set(byJid.values())]
}

export function toLastMessage(message: Pick<WaMessage, "type" | "body" | "direction" | "status" | "keyId" | "sentBy">) {
  return {
    type: message.type,
    body: message.body.slice(0, 200),
    direction: message.direction as "in" | "out",
    status: message.status,
    keyId: message.keyId ?? null,
    sentByName: message.sentBy?.name ?? null,
  }
}

export async function recountUnread(conversationIds: Types.ObjectId[]): Promise<void> {
  if (conversationIds.length === 0) return
  const counts = await WaMessageModel.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { conversation: { $in: conversationIds }, unread: true } },
    { $group: { _id: "$conversation", count: { $sum: 1 } } },
  ])
  const byId = new Map(counts.map((item) => [String(item._id), item.count]))
  await WaConversationModel.bulkWrite(
    conversationIds.map((id) => ({
      updateOne: { filter: { _id: id }, update: { $set: { unreadCount: byId.get(String(id)) ?? 0 } } },
    }))
  )
}

/** Joins chats on one number that turned out to be the same person. Keeps the oldest and everything the team wrote on either. */
async function mergeConversations(conversations: WaConversation[]): Promise<WaConversation> {
  const [keep, ...others] = [...conversations].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  const otherIds = others.map((other) => other._id)

  await WaMessageModel.updateMany({ conversation: { $in: otherIds } }, { $set: { conversation: keep._id } })
  await CrmActivityModel.updateMany({ conversation: { $in: otherIds } }, { $set: { conversation: keep._id } })

  const all = [keep, ...others]
  const jids = [...new Set(all.flatMap((item) => item.jids))]
  const phoneJid = jids.find(isPhoneJid)
  const last = await WaMessageModel.findOne({ conversation: keep._id, direction: { $ne: "note" } })
    .sort({ sentAt: -1, _id: -1 })
    .lean()

  // The addresses are unique across chats, so the other chats have to let go of them first.
  await WaConversationModel.deleteMany({ _id: { $in: otherIds } })
  const merged = await WaConversationModel.findByIdAndUpdate(
    keep._id,
    {
      $set: {
        jids,
        jid: phoneJid ?? keep.jid,
        phone: phoneJid ? phoneJid.split("@")[0] : keep.phone,
        name: all.find((item) => item.name)?.name ?? "",
        pushName: all.find((item) => item.pushName)?.pushName ?? "",
        photoUrl: all.find((item) => item.photoUrl)?.photoUrl ?? "",
        photoNextAt: all.find((item) => item.photoUrl)?.photoNextAt ?? null,
        email: all.find((item) => item.email)?.email ?? "",
        stage: all.find((item) => item.stage)?.stage ?? null,
        category: all.find((item) => item.category)?.category ?? null,
        assignedTo: all.find((item) => item.assignedTo)?.assignedTo ?? null,
        status: all.some((item) => item.status === "open") ? "open" : "closed",
        ...(last ? { lastMessage: toLastMessage(last), lastMessageAt: last.sentAt } : {}),
      },
    },
    { returnDocument: "after" }
  ).lean<WaConversation>()

  await recountUnread([keep._id])
  return merged ?? keep
}

async function resolvePerson(instance: string, person: Person, matches: WaConversation[], live: boolean): Promise<WaConversation> {
  const jids = [...person.jids]
  const phoneJid = jids.find(isPhoneJid)

  if (matches.length === 0) {
    const created = await WaConversationModel.create({
      instance,
      jid: phoneJid ?? jids[0],
      jids,
      phone: phoneJid ? phoneJid.split("@")[0] : null,
      pushName: person.pushName,
      category: (await findNumber(instance))?.category ?? null,
    })
    return created.toObject() as WaConversation
  }

  const conversation = matches.length > 1 ? await mergeConversations(matches) : matches[0]
  const set: Record<string, unknown> = {}
  if (phoneJid && !conversation.phone) {
    set.phone = phoneJid.split("@")[0]
    set.jid = phoneJid
  }
  if (person.pushName && person.pushName !== conversation.pushName && (live || !conversation.pushName)) {
    set.pushName = person.pushName
  }
  const newJids = jids.filter((jid) => !conversation.jids.includes(jid))
  if (newJids.length > 0 || Object.keys(set).length > 0) {
    await WaConversationModel.updateOne(
      { _id: conversation._id },
      { ...(Object.keys(set).length > 0 ? { $set: set } : {}), ...(newJids.length > 0 ? { $addToSet: { jids: { $each: newJids } } } : {}) }
    )
  }
  return { ...conversation, ...set } as WaConversation
}

/** Finds, creates or joins the chats these messages belong to. Returns chat by address. */
export async function resolveConversations(
  messages: ParsedMessage[],
  { instance, live }: { instance: string; live: boolean }
): Promise<Map<string, WaConversation>> {
  const people = groupPeople(messages)
  const result = new Map<string, WaConversation>()
  const existing = await WaConversationModel.find({
    instance,
    jids: { $in: people.flatMap((person) => [...person.jids]) },
  }).lean<WaConversation[]>()
  const byJid = new Map(existing.flatMap((conversation) => conversation.jids.map((jid) => [jid, conversation] as const)))

  for (const person of people) {
    let matches = [...new Set([...person.jids].map((jid) => byJid.get(jid)).filter((item) => item !== undefined))]
    for (let attempt = 0; ; attempt++) {
      try {
        const conversation = await resolvePerson(instance, person, matches, live)
        person.jids.forEach((jid) => result.set(jid, conversation))
        break
      } catch (error) {
        // Another request created the same chat a moment ago: look again and use that one.
        if (!isDuplicateKey(error) || attempt >= 3) throw error
        matches = await WaConversationModel.find({ instance, jids: { $in: [...person.jids] } }).lean<WaConversation[]>()
      }
    }
  }
  return result
}
