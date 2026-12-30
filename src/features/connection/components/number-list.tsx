import { SmartphoneIcon } from "lucide-react"

import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"

import { getNumbers } from "../queries"
import { NumberCard } from "./number-card"

export async function NumberList() {
  const numbers = await getNumbers()
  if (numbers.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SmartphoneIcon />
          </EmptyMedia>
          <EmptyTitle>No WhatsApp numbers yet</EmptyTitle>
          <EmptyDescription>Add the first one to receive and send messages.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return numbers.map((number) => <NumberCard key={number.id} number={number} />)
}

export function NumberListSkeleton() {
  return <Skeleton className="h-80 w-full rounded-xl" />
}
