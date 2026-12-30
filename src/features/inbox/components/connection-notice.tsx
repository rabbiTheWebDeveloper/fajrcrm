"use client"

import { WifiOffIcon } from "lucide-react"
import Link from "next/link"

import { useInboxSummary } from "@/hooks/use-inbox-summary"

export function ConnectionNotice({ isAdmin }: { isAdmin: boolean }) {
  const { data } = useInboxSummary()
  if (data?.connection !== "close" && data?.connection !== "unreachable") return null

  return (
    <p role="alert" className="flex items-center gap-2 border-b bg-destructive/10 px-4 py-2 text-sm text-destructive">
      <WifiOffIcon className="size-4 shrink-0" />
      <span>
        {data.connection === "close" ? "WhatsApp is disconnected." : "The WhatsApp server does not answer."} Messages
        can&apos;t be sent or received.{" "}
        {isAdmin ? (
          <Link href="/settings" className="font-medium underline underline-offset-2">
            Open settings
          </Link>
        ) : (
          "Tell an admin."
        )}
      </span>
    </p>
  )
}
