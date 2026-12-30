import { Skeleton } from "@/components/ui/skeleton"

export function ConversationListSkeleton() {
  return (
    <div role="status" aria-label="Loading chats" className="flex flex-col gap-1 p-2">
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className="flex items-center gap-3 p-2">
          <Skeleton className="size-11 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3.5 w-4/5" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function ThreadSkeleton() {
  return (
    <div role="status" aria-label="Loading messages" className="flex flex-1 flex-col justify-end gap-3 p-4">
      <Skeleton className="h-10 w-2/5 rounded-2xl" />
      <Skeleton className="h-16 w-1/2 rounded-2xl" />
      <Skeleton className="h-10 w-1/3 self-end rounded-2xl" />
      <Skeleton className="h-10 w-2/5 rounded-2xl" />
      <Skeleton className="h-14 w-1/2 self-end rounded-2xl" />
    </div>
  )
}

export function InboxSkeleton() {
  return (
    <div className="flex h-full border-t">
      <div className="w-full border-r bg-card md:w-80 lg:w-90">
        <ConversationListSkeleton />
      </div>
      <div className="hidden flex-1 md:block" />
    </div>
  )
}
