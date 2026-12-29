import {
  BriefcaseIcon,
  ContactIcon,
  LayoutDashboardIcon,
  ListTodoIcon,
  SettingsIcon,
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
  { title: "Leads", href: "/leads", icon: UserPlusIcon },
  { title: "Contacts", href: "/contacts", icon: ContactIcon },
  { title: "Deals", href: "/deals", icon: BriefcaseIcon },
  { title: "Tasks", href: "/tasks", icon: ListTodoIcon },
]

export const secondaryNav: NavItem[] = [
  { title: "Settings", href: "/settings", icon: SettingsIcon },
]
