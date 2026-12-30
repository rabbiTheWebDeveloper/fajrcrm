import {
  BriefcaseIcon,
  ContactIcon,
  HistoryIcon,
  InboxIcon,
  LayoutDashboardIcon,
  ListTodoIcon,
  SettingsIcon,
  UserPlusIcon,
  UsersIcon,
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

/** Shown to admins only. The pages check this themselves as well. */
export const adminNav: NavItem[] = [
  { title: "Team", href: "/team", icon: UsersIcon },
  { title: "Activity", href: "/activity", icon: HistoryIcon },
]

export const secondaryNav: NavItem[] = [
  { title: "Settings", href: "/settings", icon: SettingsIcon },
]
