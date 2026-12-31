"use client"

import { CircleAlertIcon, CircleCheckIcon, CircleDashedIcon } from "lucide-react"
import { useId, useOptimistic, useTransition } from "react"
import { toast } from "sonner"
import useSWR from "swr"

import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { inboxCategories, inboxLabels } from "@/config/crm"
import { request } from "@/lib/fetcher"
import { formatDateTime } from "@/lib/format"
import { formatPhone } from "@/lib/phone"

import { enableWebhook, setNumberCategory, setReadReceipts, sortNumberChats } from "../actions"
import type { ConnectionStatus, NumberItem } from "../types"
import { ImportHistory } from "./import-history"
import { NumberMenu } from "./number-menu"
import { ConnectPhone } from "./qr-code"

export function NumberCard({ number }: { number: NumberItem }) {
  const { data, error, mutate } = useSWR(`/api/whatsapp/status?number=${encodeURIComponent(number.id)}`, request<ConnectionStatus>, {
    // Quick while someone is scanning the code, slow otherwise.
    refreshInterval: (latest) => (latest?.state === "connecting" ? 4_000 : 30_000),
  })
  const refresh = () => void mutate()

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{number.label}</h2>
        </CardTitle>
        <CardAction>
          <NumberMenu number={number} isConnected={data?.state === "open"} onChanged={refresh} />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col divide-y">
        {data ? (
          <>
            <ConnectionRow number={number} status={data} onChanged={refresh} />
            <DeliveryRow number={number} status={data} onChanged={refresh} />
            <Row
              title="Old messages"
              description={
                data.importedAt
                  ? `${data.importedMessages === 1 ? "1 message is" : `${data.importedMessages.toLocaleString("en-US")} messages are`} in the CRM. Last import: ${formatDateTime(data.importedAt)}.`
                  : "Copy the chats that are already on this number into the CRM. They are not marked as unread."
              }
              action={
                <ImportHistory
                  numberId={number.id}
                  again={Boolean(data.importedAt)}
                  disabled={data.state === "unreachable"}
                  onDone={refresh}
                />
              }
            />
            <InboxRow number={number} status={data} onChanged={refresh} />
            <ReceiptsRow number={number} status={data} onChanged={refresh} />
          </>
        ) : error ? (
          <Row
            icon={bad}
            title="The status could not load"
            description={error.message}
            action={
              <Button variant="outline" onClick={refresh}>
                Try again
              </Button>
            }
          />
        ) : (
          <Skeleton className="h-60 w-full" />
        )}
      </CardContent>
    </Card>
  )
}

type RowProps = { icon?: React.ReactNode; title: string; description: React.ReactNode; action?: React.ReactNode; titleId?: string }

function Row({ icon, title, description, action, titleId }: RowProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4 first:pt-0 last:pb-0">
      <div className="min-w-60 flex-1">
        <p id={titleId} className="flex items-center gap-2 font-medium">
          {icon}
          {title}
        </p>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  )
}

const good = <CircleCheckIcon className="size-5 text-chart-2" />
const bad = <CircleAlertIcon className="size-5 text-destructive" />

type StatusRowProps = { number: NumberItem; status: ConnectionStatus; onChanged: () => void }

function ConnectionRow({ number, status, onChanged }: StatusRowProps) {
  if (status.state === "unreachable") {
    return <Row icon={bad} title="WhatsApp can't be reached" description={status.problem} />
  }
  if (status.state !== "open") {
    return (
      <Row
        icon={bad}
        title={status.state === "connecting" ? "Waiting for the phone" : "Phone not connected"}
        description="Scan a code with the phone of this number to connect it."
        action={<ConnectPhone number={number} onConnected={onChanged} />}
      />
    )
  }
  const phone = status.phone && /^\d+$/.test(status.phone) ? formatPhone(status.phone) : null
  return (
    <Row icon={good} title="Phone connected" description={[status.profileName, phone].filter(Boolean).join(" · ") || "Ready to send and receive."} />
  )
}

function DeliveryRow({ number, status, onChanged }: StatusRowProps) {
  const [pending, startTransition] = useTransition()
  const { active, otherHost, lastCallAt } = status.webhook

  if (active) {
    return (
      <Row
        icon={good}
        title="Messages arrive instantly"
        description={lastCallAt ? `Last signal from WhatsApp: ${formatDateTime(lastCallAt)}.` : "Waiting for the first signal from WhatsApp."}
      />
    )
  }
  return (
    <Row
      icon={<CircleDashedIcon className="size-5 text-muted-foreground" />}
      title="Messages arrive with a short delay"
      description={
        otherHost
          ? `Another program at ${otherHost} gets the messages of this number instantly. Turning this on replaces it.`
          : "Until instant delivery is on, the CRM looks for new messages every few seconds, and only while someone has it open."
      }
      action={
        <Button
          variant="outline"
          aria-disabled={pending}
          onClick={() =>
            !pending &&
            startTransition(async () => {
              const result = await enableWebhook(number.id)
              if (result.ok) toast("Instant delivery is on")
              else toast.error(result.error, { duration: 8000 })
              onChanged()
            })
          }
        >
          {pending ? <Spinner /> : null}
          Turn on instant delivery
        </Button>
      }
    />
  )
}

const UNSORTED = "unsorted"

function InboxRow({ number, status, onChanged }: StatusRowProps) {
  const labelId = useId()
  const [, startSaving] = useTransition()
  const [sorting, startSorting] = useTransition()
  const [category, setCategory] = useOptimistic(status.category)
  const waiting = status.unsortedChats
  const chats = waiting === 1 ? "1 chat" : `${waiting.toLocaleString("en-US")} chats`

  return (
    <>
      <Row
        titleId={labelId}
        title="Inbox for new chats"
        description="New chats on this number start here. Teammates can still move each one."
        action={
          <Select
            value={category ?? UNSORTED}
            onValueChange={(value) =>
              startSaving(async () => {
                const next = inboxCategories.find((item) => item === value) ?? null
                setCategory(next)
                const result = await setNumberCategory(number.id, next)
                if (!result.ok) toast.error(result.error)
                onChanged()
                // Hold the new choice until the fresh status is here.
                await new Promise((resolve) => setTimeout(resolve, 800))
              })
            }
          >
            <SelectTrigger aria-labelledby={labelId} className="w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={UNSORTED}>{inboxLabels.unsorted}</SelectItem>
              {inboxCategories.map((item) => (
                <SelectItem key={item} value={item}>
                  {inboxLabels[item]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
      {status.category && waiting > 0 ? (
        <Row
          title={`${chats} not sorted`}
          description={`Older chats on this number that are in no inbox yet. You can move them all to ${inboxLabels[status.category]}.`}
          action={
            <Button
              variant="outline"
              aria-disabled={sorting}
              onClick={() =>
                !sorting &&
                startSorting(async () => {
                  const result = await sortNumberChats(number.id)
                  if (result.ok) toast(result.moved === 1 ? "1 chat moved" : `${result.moved.toLocaleString("en-US")} chats moved`)
                  else toast.error(result.error)
                  onChanged()
                })
              }
            >
              {sorting ? <Spinner /> : null}
              Move {chats}
            </Button>
          }
        />
      ) : null}
    </>
  )
}

function ReceiptsRow({ number, status, onChanged }: StatusRowProps) {
  const labelId = useId()
  const [, startTransition] = useTransition()
  const [checked, setChecked] = useOptimistic(status.sendReadReceipts)

  return (
    <Row
      titleId={labelId}
      title="Blue ticks for customers"
      description="Customers see that their message was read when a teammate opens the chat."
      action={
        <Switch
          aria-labelledby={labelId}
          checked={checked}
          onCheckedChange={(next) =>
            startTransition(async () => {
              setChecked(next)
              const result = await setReadReceipts(number.id, next)
              if (!result.ok) toast.error(result.error)
              onChanged()
              // Hold the new position until the fresh status is here.
              await new Promise((resolve) => setTimeout(resolve, 800))
            })
          }
        />
      }
    />
  )
}
