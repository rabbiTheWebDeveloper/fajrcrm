import type { UserRole } from "@/lib/session"

export type TeamMember = {
  id: string
  name: string
  email: string
  phone: string
  role: UserRole
  active: boolean
  lastLoginAt: string | null
  lastSeenAt: string | null
}

export const roleLabels: Record<UserRole, string> = { "super-admin": "Super admin", admin: "Admin", agent: "Agent" }

export const ROLE_HINT =
  "Agents answer chats. Admins also see the activity log. Super admins also manage users and WhatsApp numbers."
