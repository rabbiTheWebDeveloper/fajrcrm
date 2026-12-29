import { SidebarTrigger } from "@/components/ui/sidebar"

export function AppHeader() {
  return (
    <header className="material-bar sticky top-0 z-10 flex h-12 shrink-0 items-center px-4">
      <SidebarTrigger />
    </header>
  )
}
