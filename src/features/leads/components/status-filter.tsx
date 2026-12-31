"use client"

import { useRouter } from "next/navigation"

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

type StatusFilterProps = { value: string; options: { value: string; label: string; href: string }[] }

export function StatusFilter({ value, options }: StatusFilterProps) {
  const router = useRouter()
  return (
    <Select value={value} onValueChange={(next) => router.push(options.find((option) => option.value === next)?.href ?? "/leads")}>
      <SelectTrigger aria-label="Status" className="w-52">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
