import {
  FileTextIcon,
  ImageIcon,
  ListChecksIcon,
  MapPinIcon,
  MicIcon,
  StickerIcon,
  UserIcon,
  VideoIcon,
  type LucideIcon,
} from "lucide-react"

import type { MessageType } from "./types"

const kinds: Partial<Record<MessageType, { icon: LucideIcon; label: string }>> = {
  image: { icon: ImageIcon, label: "Photo" },
  video: { icon: VideoIcon, label: "Video" },
  audio: { icon: MicIcon, label: "Voice message" },
  document: { icon: FileTextIcon, label: "File" },
  sticker: { icon: StickerIcon, label: "Sticker" },
  location: { icon: MapPinIcon, label: "Location" },
  contact: { icon: UserIcon, label: "Contact" },
  poll: { icon: ListChecksIcon, label: "Poll" },
}

/** One line that stands for a message in lists and quotes. */
export function getPreview({ type, body }: { type: MessageType; body: string }): { icon: LucideIcon | null; text: string } {
  const kind = kinds[type]
  const firstLine = body.split("\n").find((line) => line.trim()) ?? ""
  if (!kind) return { icon: null, text: firstLine || (type === "unsupported" ? "Message for the phone app" : "") }
  const showsBody = type !== "location" || !firstLine.startsWith("https://")
  return { icon: kind.icon, text: firstLine && showsBody ? firstLine : kind.label }
}
