"use client"

import { Suspense } from "react"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
} from "@/components/ui/sidebar"
import { mainNav, secondaryNav } from "@/config/navigation"
import { siteConfig } from "@/config/site"

import { NavMenu } from "./nav-menu"

type AppSidebarProps = {
  adminNav: React.ReactNode
  userMenu: React.ReactNode
}

export function AppSidebar({ adminNav, userMenu }: AppSidebarProps) {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <span className="truncate p-2 font-semibold group-data-[collapsible=icon]:invisible">
          {siteConfig.name}
        </span>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <Suspense fallback={null}>
              <NavMenu items={mainNav} />
            </Suspense>
          </SidebarGroupContent>
        </SidebarGroup>
        {adminNav}
      </SidebarContent>
      <SidebarFooter>
        <Suspense fallback={null}>
          <NavMenu items={secondaryNav} />
        </Suspense>
        {userMenu}
      </SidebarFooter>
    </Sidebar>
  )
}
