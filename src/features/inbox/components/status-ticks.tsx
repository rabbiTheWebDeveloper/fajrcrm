import { CheckCheckIcon, CheckIcon, CircleAlertIcon, ClockIcon } from "lucide-react"

import { cn } from "@/lib/utils"

import type { MessageStatus } from "../types"

const looks = {
  failed: { icon: CircleAlertIcon, label: "Not sent" },
  pending: { icon: ClockIcon, label: "Sending" },
  sent: { icon: CheckIcon, label: "Sent" },
  delivered: { icon: CheckCheckIcon, label: "Delivered" },
  read: { icon: CheckCheckIcon, label: "Read by the customer" },
  played: { icon: CheckCheckIcon, label: "Played by the customer" },
} as const

export const statusLabels: Record<MessageStatus, string> = {
  failed: looks.failed.label,
  pending: looks.pending.label,
  sent: looks.sent.label,
  delivered: looks.delivered.label,
  read: looks.read.label,
  played: looks.played.label,
}

type StatusTicksProps = { status: MessageStatus | null; className?: string; onPrimary?: boolean }

export function StatusTicks({ status, className, onPrimary = false }: StatusTicksProps) {
  if (!status) return null
  const { icon: Icon, label } = looks[status]
  const isRead = status === "read" || status === "played"
  return (
    <Icon
      role="img"
      aria-label={label}
      className={cn(
        "size-4 shrink-0",
        // On the blue bubble, "read" is full strength and everything before it is faded.
        onPrimary ? (isRead ? "opacity-100" : "opacity-70") : isRead ? "text-link" : "text-muted-foreground",
        status === "failed" && !onPrimary && "text-destructive",
        className
      )}
    />
  )
}
