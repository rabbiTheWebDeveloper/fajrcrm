import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { initials } from "@/lib/format"
import { cn } from "@/lib/utils"

type PersonAvatarProps = {
  name: string
  /** Initials show until it has loaded, and when there is none. */
  photo?: string | null
  className?: string
}

/** Decorative: the name is always written next to it. */
export function PersonAvatar({ name, photo, className }: PersonAvatarProps) {
  return (
    <Avatar aria-hidden className={cn("size-8", className)}>
      {photo ? <AvatarImage src={photo} alt="" /> : null}
      <AvatarFallback className="bg-secondary font-medium text-muted-foreground">{initials(name)}</AvatarFallback>
    </Avatar>
  )
}
