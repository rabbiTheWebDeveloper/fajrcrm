import type { UserRole } from "@/lib/session"

export type TeamMember = {
  id: string
  name: string
  email: string
  role: UserRole
  active: boolean
  lastLoginAt: string | null
  lastSeenAt: string | null
}

export const roleLabels: Record<UserRole, string> = { admin: "Admin", agent: "Agent" }
