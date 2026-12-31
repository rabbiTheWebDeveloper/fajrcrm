"use client"

import { CopyIcon } from "lucide-react"
import { useId, useState } from "react"
import { toast } from "sonner"

import { PersonAvatar } from "@/components/shared/person-avatar"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { inboxCategories, inboxLabels, leadStageLabels, leadStages } from "@/config/crm"
import { sendJson } from "@/lib/fetcher"
import { formatDateTime } from "@/lib/format"
import { formatPhone } from "@/lib/phone"

import { useChatEvents, useTeammates } from "../hooks"
import type { ConversationItem } from "../types"
import { ChatLead } from "./chat-lead"

type Changes = Partial<Pick<ConversationItem, "name" | "email" | "stage" | "category">> & { assignedTo?: string | null }
type ContactPanelProps = { conversation: ConversationItem; onChanged: (conversation: ConversationItem) => void }

const NONE = "none"

export function ContactPanel({ conversation, onChanged }: ContactPanelProps) {
  const { data: teammates } = useTeammates()
  const { assignedTo, category, phone, stage } = conversation

  async function save(changes: Changes): Promise<string | null> {
    try {
      onChanged(await sendJson<ConversationItem>(`/api/inbox/conversations/${conversation.id}`, "PATCH", changes))
      return null
    } catch (error) {
      return error instanceof Error ? error.message : "This could not be saved. Try again."
    }
  }

  async function saveChoice(changes: Changes, done: string) {
    const problem = await save(changes)
    if (problem) toast.error(problem)
    else toast(done)
  }

  const allowed = teammates?.filter((person) => person.inboxes.includes(category ?? "unsorted"))
  // Someone who left the team can still be the assignee of an old chat.
  const people =
    assignedTo && allowed && !allowed.some((person) => person.id === assignedTo.id)
      ? [...allowed, assignedTo]
      : (allowed ?? (assignedTo ? [assignedTo] : []))

  return (
    <div className="flex flex-col gap-6 p-4">
      <div className="flex flex-col items-center gap-2 pt-2 text-center">
        <PersonAvatar name={conversation.name || conversation.whatsappName} photo={conversation.photo} className="size-24 text-3xl" />
        <div className="max-w-full">
          <p className="text-lg font-semibold wrap-anywhere">{conversation.title}</p>
          {conversation.name && conversation.whatsappName && conversation.name !== conversation.whatsappName ? (
            <p className="text-sm text-muted-foreground">{conversation.whatsappName} on WhatsApp</p>
          ) : null}
        </div>
        {phone ? (
          <Button
            variant="ghost"
            onClick={() =>
              navigator.clipboard.writeText(`+${phone}`).then(
                () => toast("Number copied"),
                () => toast.error("The browser did not allow copying.")
              )
            }
          >
            <CopyIcon />
            {formatPhone(phone)}
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">WhatsApp hides this number</p>
        )}
      </div>

      <FieldGroup>
        <ChoiceField
          label="Inbox"
          value={category ?? NONE}
          options={[
            { value: NONE, label: inboxLabels.unsorted },
            ...inboxCategories.map((value) => ({ value, label: inboxLabels[value] })),
          ]}
          onChange={(value) => {
            const next = inboxCategories.find((item) => item === value) ?? null
            void saveChoice({ category: next }, `Moved to ${inboxLabels[next ?? "unsorted"]}`)
          }}
        />
        <ChoiceField
          label="Assigned to"
          value={assignedTo?.id ?? NONE}
          options={[{ value: NONE, label: "Nobody" }, ...people.map((person) => ({ value: person.id, label: person.name }))]}
          onChange={(value) => {
            const person = people.find((item) => item.id === value)
            void saveChoice({ assignedTo: person?.id ?? null }, person ? `Assigned to ${person.name}` : "Assignment removed")
          }}
        />
        <ChoiceField
          label="Lead stage"
          value={stage ?? NONE}
          options={[
            { value: NONE, label: "Not a lead" },
            ...leadStages.map((value) => ({ value, label: leadStageLabels[value] })),
          ]}
          onChange={(value) => {
            const next = leadStages.find((item) => item === value) ?? null
            void saveChoice({ stage: next }, next ? `Lead stage: ${leadStageLabels[next]}` : "No longer a lead")
          }}
        />
        <TextField
          key={`name-${conversation.name}`}
          label="Name"
          placeholder={conversation.whatsappName}
          value={conversation.name}
          onSave={(name) => save({ name })}
        />
        <TextField
          key={`email-${conversation.email}`}
          label="Email"
          type="email"
          value={conversation.email}
          onSave={(email) => save({ email })}
        />
      </FieldGroup>

      <ChatLead conversation={conversation} />
      <History conversationId={conversation.id} />
    </div>
  )
}

type ChoiceFieldProps = {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
}

function ChoiceField({ label, value, options, onChange }: ChoiceFieldProps) {
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select value={value} onValueChange={(next) => next !== value && onChange(next)}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

type TextFieldProps = {
  label: string
  type?: string
  placeholder?: string
  value: string
  /** Resolves with the problem, or null when saved. */
  onSave: (value: string) => Promise<string | null>
}

function TextField({ label, type = "text", placeholder, value, onSave }: TextFieldProps) {
  const id = useId()
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const isChanged = draft.trim() !== value

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (pending || !isChanged) return
    setPending(true)
    const problem = await onSave(draft.trim())
    setPending(false)
    setError(problem)
    if (!problem) toast(`${label} saved`)
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <div className="flex gap-2">
          <Input
            id={id}
            type={type}
            placeholder={placeholder}
            autoComplete="off"
            maxLength={120}
            value={draft}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(event) => setDraft(event.target.value)}
          />
          {isChanged ? (
            <Button type="submit" aria-disabled={pending}>
              Save
            </Button>
          ) : null}
        </div>
        {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
      </Field>
    </form>
  )
}

function History({ conversationId }: { conversationId: string }) {
  const { data, error, isLoading } = useChatEvents(conversationId)

  return (
    <section aria-labelledby="chat-history" className="flex flex-col gap-3">
      <h3 id="chat-history" className="text-sm font-medium">
        Team activity
      </h3>
      {isLoading ? <Skeleton className="h-20 w-full" /> : null}
      {error && !data ? <p className="text-sm text-muted-foreground">The activity could not load.</p> : null}
      {data?.length === 0 ? <p className="text-sm text-muted-foreground">Nobody has worked on this chat yet.</p> : null}
      <ol className="flex flex-col gap-3">
        {data?.map((event) => (
          <li key={event.id} className="text-sm">
            <p className="wrap-anywhere">
              <span className="font-medium">{event.userName}</span> {event.text}
            </p>
            <time dateTime={event.at} className="text-xs text-muted-foreground">
              {formatDateTime(event.at)}
            </time>
          </li>
        ))}
      </ol>
    </section>
  )
}
