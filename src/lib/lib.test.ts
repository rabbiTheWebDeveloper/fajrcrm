import { describe, expect, it } from "vitest"

import { dayKey, formatDayHeading, formatListTime, initials, startOfToday } from "./format"
import { formatPhone, normalizePhone } from "./phone"

describe("normalizePhone", () => {
  it.each([
    ["01726278251", "8801726278251"],
    ["01712-345678", "8801712345678"],
    ["+880 1712 345678", "8801712345678"],
    ["8801712345678", "8801712345678"],
    ["1712345678", "8801712345678"],
    ["00447911123456", "447911123456"],
    ["+44 7911 123456", "447911123456"],
  ])("%s → %s", (input, expected) => expect(normalizePhone(input)).toBe(expected))

  it.each(["", "abc", "01726278251$", "12345", "+"])("rejects %j", (input) => expect(normalizePhone(input)).toBeNull())

  it("shows Bangladeshi numbers in groups", () => expect(formatPhone("8801712345678")).toBe("+880 1712-345678"))
})

describe("dates in office time (UTC+6)", () => {
  const now = new Date("2026-12-30T19:30:00Z") // 31 Dec 01:30 in Dhaka

  it("starts the day at midnight in Dhaka", () => {
    expect(startOfToday(now).toISOString()).toBe("2026-12-30T18:00:00.000Z")
    expect(dayKey(now)).toBe("2026-12-31")
  })

  it("labels today and yesterday by office days", () => {
    expect(formatDayHeading("2026-12-30T18:05:00Z", now)).toBe("Today")
    expect(formatDayHeading("2026-12-30T17:55:00Z", now)).toBe("Yesterday")
    expect(formatListTime("2026-12-30T17:55:00Z", now)).toBe("Yesterday")
  })
})

describe("initials", () => {
  it.each([
    ["Abdul Karim", "AK"],
    ["নাদিয়া", "না".slice(0, 1)],
    ["+880 1712", "#"],
    ["🙂", "#"],
  ])("%s → %s", (name, expected) => expect(initials(name)).toBe(expected))
})
