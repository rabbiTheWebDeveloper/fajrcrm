"use client"

import { useSyncExternalStore } from "react"

import { request, RequestError } from "@/lib/fetcher"

import type { MessageItem } from "./types"

/**
 * Messages on their way to the server. Kept outside the components, so switching to another chat neither stops
 * nor hides a message that is still being sent.
 */
export type OutboxItem = {
  clientId: string
  conversationId: string
  kind: "message" | "voice" | "note"
  text: string
  file: File | null
  seconds: number | null
  quoted: { id: string; type: MessageItem["type"]; body: string } | null
  createdAt: string
  error: string | null
}

let items: OutboxItem[] = []
const listeners = new Set<() => void>()
const NONE: OutboxItem[] = []

function update(next: OutboxItem[]) {
  items = next
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useOutbox(conversationId: string): OutboxItem[] {
  const all = useSyncExternalStore(
    subscribe,
    () => items,
    () => NONE
  )
  return all.filter((item) => item.conversationId === conversationId)
}

export function discard(clientId: string) {
  update(items.filter((item) => item.clientId !== clientId))
}

async function transmit(item: OutboxItem): Promise<MessageItem> {
  const form = new FormData()
  form.set("clientId", item.clientId)
  form.set("text", item.text)
  form.set("kind", item.kind)
  if (item.quoted) form.set("quotedId", item.quoted.id)
  if (item.file) form.set("file", item.file)
  if (item.seconds) form.set("seconds", String(item.seconds))
  return request<MessageItem>(`/api/inbox/conversations/${item.conversationId}/messages`, { method: "POST", body: form })
}

type Draft = Pick<OutboxItem, "conversationId" | "kind" | "text" | "file" | "seconds" | "quoted">

/** Shows the message at once and sends it. Resolves when the server has it, or with the reason why not. */
export async function send(draft: Draft): Promise<{ error: string | null }> {
  const item: OutboxItem = { ...draft, clientId: crypto.randomUUID(), createdAt: new Date().toISOString(), error: null }
  update([...items, item])
  return attempt(item)
}

/** Same clientId as before, so a message the server did receive is not sent to the customer twice. */
export async function resend(item: OutboxItem): Promise<{ error: string | null }> {
  update(items.map((other) => (other.clientId === item.clientId ? { ...other, error: null } : other)))
  return attempt(item)
}

async function attempt(item: OutboxItem): Promise<{ error: string | null }> {
  try {
    await transmit(item)
    return { error: null }
  } catch (error) {
    const reason = error instanceof RequestError ? error.message : "Something went wrong. Try again."
    update(items.map((other) => (other.clientId === item.clientId ? { ...other, error: reason } : other)))
    return { error: reason }
  }
}
