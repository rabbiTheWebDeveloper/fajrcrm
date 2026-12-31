"use client"

import { PlusIcon } from "lucide-react"
import { useRouter } from "next/navigation"

import { AddLeadDialog } from "@/components/shared/add-lead-dialog"
import { Button } from "@/components/ui/button"

export function AddLeadButton() {
  const router = useRouter()
  return (
    <AddLeadDialog onAdded={() => router.refresh()}>
      <Button size="lg">
        <PlusIcon />
        Add lead
      </Button>
    </AddLeadDialog>
  )
}
