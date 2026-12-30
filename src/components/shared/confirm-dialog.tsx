"use client"

import { useState, useTransition } from "react"

import { FormError } from "@/components/shared/form-error"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"

type ConfirmDialogProps = {
  open: boolean
  onClose: () => void
  title: string
  /** What will happen, in plain words. */
  description: string
  confirmLabel: string
  onConfirm: () => Promise<{ ok: true } | { ok: false; error: string }>
}

/** Only for things that can't be undone. Everything else happens at once and offers Undo. */
export function ConfirmDialog({ open, onClose, title, description, confirmLabel, onConfirm }: ConfirmDialogProps) {
  const [error, setError] = useState<string>()
  const [pending, startTransition] = useTransition()

  function close() {
    setError(undefined)
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <FormError>{error}</FormError>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            aria-disabled={pending}
            onClick={() =>
              !pending &&
              startTransition(async () => {
                const result = await onConfirm()
                if (result.ok) close()
                else setError(result.error)
              })
            }
          >
            {pending ? <Spinner /> : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
