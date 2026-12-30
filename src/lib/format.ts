import { siteConfig } from "@/config/site"

const { timeZone } = siteConfig

const timeFormat = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone })
const weekdayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone })
const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone })
const longDayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone,
})
const fullDayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone,
})
const keyFormat = new Intl.DateTimeFormat("en-CA", { timeZone })

const DAY = 86_400_000

/** "2026-12-30" in the office time zone. */
export function dayKey(date: Date): string {
  return keyFormat.format(date)
}

/** Midnight today in the office time zone. */
export function startOfToday(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
    timeZone,
  }).formatToParts(now)
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0)
  const sinceMidnight = ((get("hour") * 60 + get("minute")) * 60 + get("second")) * 1000
  return new Date(Math.floor(now.getTime() / 1000) * 1000 - sinceMidnight)
}

export function formatTime(value: string | Date): string {
  return timeFormat.format(new Date(value))
}

/** Heading between messages: "Today", "Yesterday", "Monday 28 December", "3 Jan 2025". */
export function formatDayHeading(value: string | Date, now = new Date()): string {
  const date = new Date(value)
  const key = dayKey(date)
  if (key === dayKey(now)) return "Today"
  if (key === dayKey(new Date(now.getTime() - DAY))) return "Yesterday"
  return key.slice(0, 4) === dayKey(now).slice(0, 4) ? longDayFormat.format(date) : fullDayFormat.format(date)
}

/** Short stamp for lists: "3:04 PM", "Yesterday", "Mon", "3 Dec", "3 Dec 2025". */
export function formatListTime(value: string | Date, now = new Date()): string {
  const date = new Date(value)
  const key = dayKey(date)
  if (key === dayKey(now)) return timeFormat.format(date)
  if (key === dayKey(new Date(now.getTime() - DAY))) return "Yesterday"
  if (now.getTime() - date.getTime() < 6 * DAY) return weekdayFormat.format(date)
  return key.slice(0, 4) === dayKey(now).slice(0, 4) ? dayFormat.format(date) : fullDayFormat.format(date)
}

/** "3:04 PM" today, otherwise "30 Dec, 3:04 PM". */
export function formatDateTime(value: string | Date, now = new Date()): string {
  const date = new Date(value)
  const time = timeFormat.format(date)
  if (dayKey(date) === dayKey(now)) return `Today, ${time}`
  const day = dayKey(date).slice(0, 4) === dayKey(now).slice(0, 4) ? dayFormat : fullDayFormat
  return `${day.format(date)}, ${time}`
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function formatDuration(seconds: number): string {
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`
}

export function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{M}\s]/gu, " ").trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return "#"
  const first = Array.from(words[0])[0]
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] : ""
  return (first + last).toUpperCase()
}
