"use client"

import { ChevronsUpDownIcon, LogOutIcon } from "lucide-react"
import { useTransition } from "react"

import { PersonAvatar } from "@/components/shared/person-avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { adminNav, superAdminNav } from "@/config/navigation"

import { NavMenu } from "./nav-menu"

export function AdminNav({ showSuperAdmin }: { showSuperAdmin: boolean }) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Manage</SidebarGroupLabel>
      <SidebarGroupContent>
        <NavMenu items={showSuperAdmin ? [superAdminNav, ...adminNav] : adminNav} />
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

type UserMenuProps = { name: string; email: string; signOut: () => Promise<void> }

export function UserMenu({ name, email, signOut }: UserMenuProps) {
  const [pending, startTransition] = useTransition()

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg">
              <PersonAvatar name={name} />
              <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
              <ChevronsUpDownIcon className="text-muted-foreground" />
              <span className="sr-only">Account menu</span>
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="min-w-56">
            <DropdownMenuLabel className="truncate font-normal text-muted-foreground">{email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={pending} onSelect={() => startTransition(() => signOut())}>
              <LogOutIcon />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export function UserMenuSkeleton() {
  return <Skeleton className="h-12 w-full rounded-lg" />
}
