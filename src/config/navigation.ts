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

export type NavItem = {
  title: string
  href: string
  icon: LucideIcon
}

export const mainNav: NavItem[] = [
  { title: "Dashboard", href: "/dashboard", icon: LayoutDashboardIcon },
  { title: "Inbox", href: "/inbox", icon: InboxIcon },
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
