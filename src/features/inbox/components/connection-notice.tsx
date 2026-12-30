"use client"

import { WifiOffIcon } from "lucide-react"
import Link from "next/link"

import { useInboxSummary } from "@/hooks/use-inbox-summary"

const list = new Intl.ListFormat("en", { type: "conjunction" })

export function ConnectionNotice({ canManageNumbers }: { canManageNumbers: boolean }) {
  const numbers = useInboxSummary().data?.numbers ?? []
  const down = numbers.filter((number) => number.state === "close" || number.state === "unreachable")
  if (down.length === 0) return null

  // With a single number its name adds nothing.
  const names = numbers.length === 1 ? "WhatsApp" : list.format(down.map((number) => number.label))
  const unreachable = down.every((number) => number.state === "unreachable")

  return (
    <p role="alert" className="flex items-center gap-2 border-b bg-destructive/10 px-4 py-2 text-sm text-destructive">
      <WifiOffIcon className="size-4 shrink-0" />
      <span>
        {unreachable ? "The WhatsApp server does not answer" : `${names} ${down.length === 1 ? "is" : "are"} disconnected`}.
        Messages can&apos;t be sent or received{numbers.length === 1 ? "" : " there"}.{" "}
        {canManageNumbers ? (
          <Link href="/super-admin/whatsapp" className="font-medium underline underline-offset-2">
            Open WhatsApp numbers
          </Link>
        ) : (
          "Tell a super admin."
        )}
      </span>
    </p>
  )
}
