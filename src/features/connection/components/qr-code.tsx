"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import useSWR from "swr"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { request } from "@/lib/fetcher"

import { startPairing } from "../actions"
import type { ConnectionStatus } from "../types"

type QrCodeProps = {
  number: { id: string; label: string }
  initialQr: string | null
  /** Called once, when the phone is connected. */
  onConnected: () => void
}

/** The content of a dialog: shows the code and waits until the phone has scanned it. */
export function QrCode({ number, initialQr, onConnected }: QrCodeProps) {
  const [qr, setQr] = useState(initialQr)
  const [pending, startTransition] = useTransition()

  useSWR(`/api/whatsapp/status?number=${encodeURIComponent(number.id)}`, request<ConnectionStatus>, {
    refreshInterval: 3_000,
    onSuccess: (status) => {
      if (status.state !== "open") return
      toast(`${number.label} is connected`)
      onConnected()
    },
  })

  const load = () =>
    !pending &&
    startTransition(async () => {
      const result = await startPairing(number.id)
      if (!result.ok) toast.error(result.error)
      else if (!result.qr) toast("There is no code yet. Try again in a few seconds.")
      else setQr(result.qr)
    })

  return (
    <>
      <DialogHeader>
        <DialogTitle>Connect {number.label}</DialogTitle>
        <DialogDescription>
          On the phone of this number, open WhatsApp, then Settings, Linked devices, Link a device. Scan this code there.
        </DialogDescription>
      </DialogHeader>
      {qr ? (
        // A generated image that is only valid for a few seconds.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={qr} alt="QR code to connect WhatsApp" className="mx-auto size-64 rounded-lg bg-primary-foreground p-2" />
      ) : (
        <p className="mx-auto flex size-64 items-center justify-center rounded-lg bg-muted p-6 text-center text-sm text-muted-foreground">
          The WhatsApp server has no code ready yet.
        </p>
      )}
      <p role="status" className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
        <Spinner />
        Waiting for the phone
      </p>
      <Button variant="outline" onClick={load} aria-disabled={pending}>
        {pending ? <Spinner /> : null}
        Get a new code
      </Button>
    </>
  )
}

export function ConnectPhone({ number, onConnected }: { number: { id: string; label: string }; onConnected: () => void }) {
  const [code, setCode] = useState<{ qr: string | null } | null>(null)
  const [pending, startTransition] = useTransition()

  return (
    <>
      <Button
        aria-disabled={pending}
        onClick={() =>
          !pending &&
          startTransition(async () => {
            const result = await startPairing(number.id)
            if (result.ok) setCode({ qr: result.qr })
            else toast.error(result.error)
          })
        }
      >
        {pending ? <Spinner /> : null}
        Connect phone
      </Button>
      <Dialog open={code !== null} onOpenChange={(open) => !open && setCode(null)}>
        <DialogContent>
          {code ? (
            <QrCode
              number={number}
              initialQr={code.qr}
              onConnected={() => {
                setCode(null)
                onConnected()
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
