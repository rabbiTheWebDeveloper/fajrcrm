import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { initials } from "@/lib/format"
import { cn } from "@/lib/utils"

/** Decorative: the name is always written next to it. */
export function PersonAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <Avatar aria-hidden className={cn("size-8", className)}>
      <AvatarFallback className="bg-secondary font-medium text-muted-foreground">{initials(name)}</AvatarFallback>
    </Avatar>
  )
}
