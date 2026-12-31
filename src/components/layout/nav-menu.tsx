"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import {
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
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

/** The inboxes below "Inbox", each with its own unread count. */
function SubMenu({ items, pathname }: { items: NonNullable<NavItem["items"]>; pathname: string }) {
  const { data } = useInboxSummary()
  const { setOpenMobile } = useSidebar()

  return (
    <SidebarMenuSub className="mr-0 pr-0">
      {items.map(({ title, href, view }) => {
        const isActive = pathname === href
        const unread = data?.unreadByInbox[view] ?? 0
        return (
          <SidebarMenuSubItem key={href}>
            <SidebarMenuSubButton asChild isActive={isActive}>
              <Link href={href} aria-current={isActive ? "page" : undefined} onClick={() => setOpenMobile(false)}>
                <span className="min-w-0 flex-1 truncate">{title}</span>
                {unread > 0 ? (
                  <span className="shrink-0 text-xs font-medium tabular-nums">
                    {unread > 99 ? "99+" : unread}
                    <span className="sr-only"> unread chats</span>
                  </span>
                ) : null}
              </Link>
            </SidebarMenuSubButton>
          </SidebarMenuSubItem>
        )
      })}
    </SidebarMenuSub>
  )
}

export function NavMenu({ items }: { items: NavItem[] }) {
  const pathname = usePathname()
  const { setOpenMobile, state, isMobile } = useSidebar()
  // The narrow sidebar shows icons only, so there the icon also stands for the pages below it.
  const showsSubItems = isMobile || state === "expanded"

  return (
    <SidebarMenu>
      {items.map(({ title, href, icon: Icon, items: subItems }) => {
        const isBelow = pathname.startsWith(`${href}/`) && !(subItems && showsSubItems)
        const isActive = pathname === href || isBelow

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
            {subItems ? <SubMenu items={subItems} pathname={pathname} /> : null}
          </SidebarMenuItem>
        )
      })}
    </SidebarMenu>
  )
}
