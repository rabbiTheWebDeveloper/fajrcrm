"use client"

import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { sendJson } from "@/lib/fetcher"

type Step = { page: number; pages: number; done: boolean; messages: number }
type ImportHistoryProps = { numberId: string; again: boolean; disabled: boolean; onDone: () => void }

export function ImportHistory({ numberId, again, disabled, onDone }: ImportHistoryProps) {
  const [progress, setProgress] = useState<{ page: number; pages: number } | null>(null)
  /** Page to go on from after a stop or an error. */
  const [resumeAt, setResumeAt] = useState(1)
  const stopped = useRef(false)

  // Leaving the page would stop the import without a word.
  useEffect(() => {
    if (!progress) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [progress])
  useEffect(() => () => void (stopped.current = true), [])

  async function run() {
    stopped.current = false
    let page = resumeAt
    setProgress({ page: page - 1, pages: Math.max(page, 1) })
    try {
      while (!stopped.current) {
        const step = await sendJson<Step>("/api/whatsapp/import", "POST", { numberId, page })
        setProgress({ page, pages: step.pages })
        if (step.done) {
          setResumeAt(1)
          toast("Old messages imported")
          onDone()
          break
        }
        page += 1
        setResumeAt(page)
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The import stopped. Try again.")
    } finally {
      setProgress(null)
    }
  }

  if (progress) {
    const percent = Math.min(100, Math.round((progress.page / progress.pages) * 100))
    return (
      <div className="flex w-full items-center gap-3 sm:w-80">
        <Progress value={percent} aria-label="Import progress" />
        <span className="w-10 text-right text-sm tabular-nums">{percent}%</span>
        <Button variant="outline" size="sm" onClick={() => (stopped.current = true)}>
          Stop
        </Button>
      </div>
    )
  }

  return (
    <Button variant="outline" disabled={disabled} onClick={() => void run()}>
      {resumeAt > 1 ? "Continue import" : again ? "Import again" : "Import old messages"}
    </Button>
  )
}
