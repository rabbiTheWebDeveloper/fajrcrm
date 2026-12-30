"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"

import { startPairing } from "../actions"

/** The row that shows this disappears once the phone is connected, and closes the dialog with it. */
export function PairPhone() {
  const [qr, setQr] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const load = () =>
    !pending &&
    startTransition(async () => {
      const result = await startPairing()
      if (!result.ok) toast.error(result.error)
      else if (!result.qr) toast("The phone is connecting. This takes a few seconds.")
      else setQr(result.qr)
    })

  return (
    <>
      <Button onClick={load} aria-disabled={pending}>
        {pending ? <Spinner /> : null}
        Connect phone
      </Button>
      <Dialog open={qr !== null} onOpenChange={(open) => !open && setQr(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Scan this code</DialogTitle>
            <DialogDescription>
              On the office phone, open WhatsApp, then Settings, Linked devices, Link a device.
            </DialogDescription>
          </DialogHeader>
          {/* A generated image that is only valid for a few seconds. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr ? <img src={qr} alt="QR code to connect WhatsApp" className="mx-auto size-64 rounded-lg bg-primary-foreground p-2" /> : null}
          <Button variant="outline" onClick={load} aria-disabled={pending}>
            {pending ? <Spinner /> : null}
            Get a new code
          </Button>
        </DialogContent>
      </Dialog>
    </>
  )
}
