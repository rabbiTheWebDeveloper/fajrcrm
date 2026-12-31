import {
  BriefcaseIcon,
  ContactIcon,
  HistoryIcon,
  InboxIcon,
  LayoutDashboardIcon,
  ListTodoIcon,
  SettingsIcon,
  ShieldCheckIcon,
  UserPlusIcon,
  type LucideIcon,
} from "lucide-react"

import { inboxLabels, inboxViews, type InboxView } from "@/config/crm"

export type NavItem = {
  title: string
  href: string
  icon: LucideIcon
  /** Pages below this one, listed under it. */
  items?: { title: string; href: string; view: InboxView }[]
}

export const mainNav: NavItem[] = [
  { title: "Dashboard", href: "/dashboard", icon: LayoutDashboardIcon },
  {
    title: "Inbox",
    href: "/inbox",
    icon: InboxIcon,
    items: inboxViews.map((view) => ({ title: inboxLabels[view], href: `/inbox/${view}`, view })),
  },
  { title: "Leads", href: "/leads", icon: UserPlusIcon },
  { title: "Contacts", href: "/contacts", icon: ContactIcon },
  { title: "Deals", href: "/deals", icon: BriefcaseIcon },
  { title: "Tasks", href: "/tasks", icon: ListTodoIcon },
]

export const superAdminNav: NavItem = { title: "Super admin", href: "/super-admin", icon: ShieldCheckIcon }

/** Shown to admins only. The pages check this themselves as well. */
export const adminNav: NavItem[] = [
  { title: "Activity", href: "/activity", icon: HistoryIcon },
]

export const secondaryNav: NavItem[] = [
  { title: "Settings", href: "/settings", icon: SettingsIcon },
]
