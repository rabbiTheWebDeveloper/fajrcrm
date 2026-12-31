import { Suspense } from "react"

import { AppHeader } from "@/components/layout/app-header"
import { AppSidebar } from "@/components/layout/app-sidebar"
import { AdminNav, MainNav, UserMenu, UserMenuSkeleton } from "@/components/layout/user-nav"
import { RealtimeProvider } from "@/components/shared/realtime"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { Toaster } from "@/components/ui/sonner"
import { signOut } from "@/features/auth/actions"
import { hasSuperAdmin, requireUser } from "@/lib/session"

async function SignedInMainNav() {
  return <MainNav inboxes={(await requireUser()).inboxes} />
}

async function SignedInAdminNav() {
  const user = await requireUser()
  if (user.role === "agent") return null
  return <AdminNav showSuperAdmin={user.role === "super-admin" || !(await hasSuperAdmin())} />
}

async function SignedInUserMenu() {
  const user = await requireUser()
  return <UserMenu name={user.name} email={user.email} signOut={signOut} />
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <RealtimeProvider>
      <SidebarProvider>
        <AppSidebar
          mainNav={
            <Suspense fallback={null}>
              <SignedInMainNav />
            </Suspense>
          }
          adminNav={
            <Suspense fallback={null}>
              <SignedInAdminNav />
            </Suspense>
          }
          userMenu={
            <Suspense fallback={<UserMenuSkeleton />}>
              <SignedInUserMenu />
            </Suspense>
          }
        />
        <SidebarInset className="min-w-0">
          <AppHeader />
          {children}
        </SidebarInset>
      </SidebarProvider>
      <Toaster position="top-center" />
    </RealtimeProvider>
  )
}
