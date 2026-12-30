"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"

/** Switches between pages that belong together. */
export function LinkTabs({ label, items }: { label: string; items: { title: string; href: string }[] }) {
  const pathname = usePathname()

  return (
    <nav aria-label={label} className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-secondary p-1">
      {items.map(({ title, href }) => {
        const isActive = pathname === href
        return (
          <Link
            key={href}
            href={href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-lg px-4 py-1.5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              isActive ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {title}
          </Link>
        )
      })}
    </nav>
  )
}
