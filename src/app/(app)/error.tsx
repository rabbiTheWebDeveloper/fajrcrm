"use client"

import { useEffect } from "react"

import { Button } from "@/components/ui/button"

type AppErrorProps = {
  error: unknown
  retry: () => void
}

export default function AppError({ error, retry }: AppErrorProps) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <Button onClick={() => retry()}>Try again</Button>
    </div>
  )
}
