"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import {
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import type { NavItem } from "@/config/navigation"
import { useInboxSummary } from "@/hooks/use-inbox-summary"

function UnreadBadge() {
  const { data } = useInboxSummary()
  if (!data?.unreadChats) return null
  return (
    <SidebarMenuBadge>
      {data.unreadChats > 99 ? "99+" : data.unreadChats}
      <span className="sr-only"> unread chats</span>
    </SidebarMenuBadge>
  )
}

export function NavMenu({ items }: { items: NavItem[] }) {
  const pathname = usePathname()
  const { setOpenMobile } = useSidebar()

  return (
    <SidebarMenu>
      {items.map(({ title, href, icon: Icon }) => {
        const isActive = pathname === href || pathname.startsWith(`${href}/`)

        return (
          <SidebarMenuItem key={href}>
            <SidebarMenuButton asChild isActive={isActive} tooltip={title}>
              <Link
                href={href}
                aria-current={isActive ? "page" : undefined}
                onClick={() => setOpenMobile(false)}
              >
                <Icon />
                <span>{title}</span>
              </Link>
            </SidebarMenuButton>
            {href === "/inbox" ? <UnreadBadge /> : null}
          </SidebarMenuItem>
        )
      })}
    </SidebarMenu>
  )
}
