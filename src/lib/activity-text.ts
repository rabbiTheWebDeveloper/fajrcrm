import type { ActivityType } from "@/model/crm-activity-model"

type Activity = { type: ActivityType; count: number | null; detail: string | null; conversationName: string | null }

/** Finishes the sentence that starts with a teammate's name: "Nadia · read 3 messages from Karim". */
export function describeActivity({ type, count, detail, conversationName }: Activity): string {
  const link = (word: string) => (conversationName ? ` ${word} ${conversationName}` : "")
  switch (type) {
    case "auth.login":
      return "signed in"
    case "auth.logout":
      return "signed out"
    case "auth.reset":
      return "set a new password with an emailed code"
    case "messages.read":
      return `read ${count === 1 ? "1 message" : `${count ?? 0} messages`}${link("from")}`
    case "message.sent":
      return `sent ${detail ?? "a message"}${link("to")}`
    case "message.failed":
      return `could not send ${detail ?? "a message"}${link("to")}`
    case "note.added":
      return `added a note${link("about")}`
    case "conversation.assigned":
      return detail ? `assigned${conversationName ? ` ${conversationName}` : " this chat"} to ${detail}` : `removed the assignment${link("of")}`
    case "conversation.moved":
      return `moved ${conversationName ?? "this chat"} to ${detail ?? "another inbox"}`
    case "conversation.closed":
      return `closed the chat${link("with")}`
    case "conversation.reopened":
      return `reopened the chat${link("with")}`
    case "contact.updated":
      return `changed ${detail ?? "the details"}${link("of")}`
    case "lead.added":
      return detail ?? "added a lead"
    case "team.added":
      return `added ${detail ?? "someone"} to the team`
    case "team.updated":
      return `changed ${detail ?? "a teammate"}`
    case "team.password":
      return `set a new password for ${detail ?? "a teammate"}`
    case "team.removed":
      return `deleted the account of ${detail ?? "a teammate"}`
    case "team.signedOut":
      return `signed ${detail ?? "a teammate"} out everywhere`
    case "whatsapp.updated":
      return detail ?? "changed the WhatsApp settings"
  }
}

export const activityGroups = {
  read: { label: "Reading", types: ["messages.read"] },
  sent: { label: "Sending", types: ["message.sent", "message.failed", "note.added"] },
  chats: {
    label: "Chat changes",
    types: ["conversation.assigned", "conversation.moved", "conversation.closed", "conversation.reopened", "contact.updated"],
  },
  leads: { label: "Leads", types: ["lead.added"] },
  logins: { label: "Sign-ins", types: ["auth.login", "auth.logout", "auth.reset"] },
  settings: { label: "Team and settings", types: ["team.added", "team.updated", "team.password", "team.removed", "team.signedOut", "whatsapp.updated"] },
} as const satisfies Record<string, { label: string; types: readonly ActivityType[] }>

export type ActivityGroup = keyof typeof activityGroups
