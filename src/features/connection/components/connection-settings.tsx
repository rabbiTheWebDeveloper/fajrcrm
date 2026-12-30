"use client"

import { CircleAlertIcon, CircleCheckIcon, CircleDashedIcon } from "lucide-react"
import { useOptimistic, useTransition } from "react"
import { toast } from "sonner"
import useSWR from "swr"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { request } from "@/lib/fetcher"
import { formatDateTime } from "@/lib/format"
import { formatPhone } from "@/lib/phone"

import { enableWebhook, setReadReceipts } from "../actions"
import type { ConnectionStatus } from "../types"
import { ImportHistory } from "./import-history"
import { PairPhone } from "./pair-phone"

export function ConnectionSettings() {
  const { data, error, mutate } = useSWR("/api/whatsapp/status", request<ConnectionStatus>, {
    // Quick while someone is scanning the code, slow otherwise.
    refreshInterval: (latest) => (latest?.state === "open" ? 30_000 : 4_000),
  })

  if (!data) {
    if (!error) return <Skeleton className="h-80 w-full rounded-xl" />
    return (
      <Card>
        <CardHeader>
          <CardTitle>WhatsApp</CardTitle>
          <CardDescription>{error.message}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={() => void mutate()}>
            Try again
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>WhatsApp</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col divide-y">
        <ConnectionRow status={data} />
        <DeliveryRow status={data} onChanged={() => void mutate()} />
        <Row
          title="Old messages"
          description={
            data.importedAt
              ? `${data.importedMessages.toLocaleString("en-US")} messages are in the CRM. Last import: ${formatDateTime(data.importedAt)}.`
              : "Copy the chats that are already on this number into the CRM. They are not marked as unread."
          }
          action={<ImportHistory again={Boolean(data.importedAt)} disabled={data.state === "unreachable"} onDone={() => void mutate()} />}
        />
        <ReceiptsRow status={data} onChanged={() => void mutate()} />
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

function ConnectionRow({ status }: { status: ConnectionStatus }) {
  if (status.state === "unreachable") {
    return <Row icon={bad} title="WhatsApp can't be reached" description={status.problem} />
  }
  if (status.state !== "open") {
    return (
      <Row
        icon={bad}
        title={status.state === "connecting" ? "Waiting for the phone" : "Phone not connected"}
        description="Scan a code with the office phone to connect it."
        action={<PairPhone />}
      />
    )
  }
  const phone = status.phone && /^\d+$/.test(status.phone) ? formatPhone(status.phone) : null
  return (
    <Row icon={good} title="Phone connected" description={[status.profileName, phone].filter(Boolean).join(" · ") || "Ready to send and receive."} />
  )
}

function DeliveryRow({ status, onChanged }: { status: ConnectionStatus; onChanged: () => void }) {
  const [pending, startTransition] = useTransition()
  const { active, lastCallAt } = status.webhook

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
      description="Until instant delivery is on, the CRM looks for new messages every few seconds, and only while someone has it open."
      action={
        <Button
          variant="outline"
          aria-disabled={pending}
          onClick={() =>
            !pending &&
            startTransition(async () => {
              const result = await enableWebhook()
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

function ReceiptsRow({ status, onChanged }: { status: ConnectionStatus; onChanged: () => void }) {
  const [, startTransition] = useTransition()
  const [checked, setChecked] = useOptimistic(status.sendReadReceipts)

  return (
    <Row
      titleId="receipts-label"
      title="Blue ticks for customers"
      description="Customers see that their message was read when a teammate opens the chat."
      action={
        <Switch
          aria-labelledby="receipts-label"
          checked={checked}
          onCheckedChange={(next) =>
            startTransition(async () => {
              setChecked(next)
              const result = await setReadReceipts(next)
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
