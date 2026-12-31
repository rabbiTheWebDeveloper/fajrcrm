"use client"

import { CheckIcon, ChevronDownIcon } from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { inboxLabels, type InboxView } from "@/config/crm"
import { useInboxSummary } from "@/hooks/use-inbox-summary"
import { cn } from "@/lib/utils"

const ALL = "All chats"

/** Names the inbox above its list, and switches to another one. The sidebar is out of sight on phones. */
export function InboxSwitcher({ view, inboxes }: { view: InboxView | null; inboxes: InboxView[] }) {
  const { data } = useInboxSummary()
  if (inboxes.length === 1) return <h2 className="min-w-0 truncate px-1 font-semibold">{inboxLabels[inboxes[0]]}</h2>

  const choices = [
    { value: null, label: ALL, href: "/inbox", unread: data?.unreadChats },
    ...inboxes.map((value) => ({ value, label: inboxLabels[value], href: `/inbox/${value}`, unread: data?.unreadByInbox[value] })),
  ]

  return (
    <h2 className="-ml-1 min-w-0">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            aria-label={`${view ? inboxLabels[view] : ALL}. Switch inbox`}
            className="max-w-full px-2 text-base font-semibold"
          >
            <span className="truncate">{view ? inboxLabels[view] : ALL}</span>
            <ChevronDownIcon className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-56">
          {choices.map(({ value, label, href, unread }) => (
            <DropdownMenuItem key={href} asChild>
              <Link href={href} aria-current={value === view ? "page" : undefined}>
                <CheckIcon className={cn(value !== view && "invisible")} />
                <span className="flex-1">{label}</span>
                {unread ? (
                  <span className="text-muted-foreground tabular-nums">
                    {unread > 99 ? "99+" : unread}
                    <span className="sr-only"> unread chats</span>
                  </span>
                ) : null}
              </Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </h2>
  )
}
