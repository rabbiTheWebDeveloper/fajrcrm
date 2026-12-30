"use client"

import { formatTime } from "@/lib/format"
import { Button } from "@/components/ui/button"

import { discard, resend, type OutboxItem } from "../outbox"
import { FileCard } from "./message-media"
import { Quote } from "./message-row"
import { MessageText } from "./message-text"
import { StatusTicks } from "./status-ticks"

/** A message that is on its way to the server, or did not get there. */
export function OutboxRow({ item, onSent }: { item: OutboxItem; onSent: () => void }) {
  return (
    <div className="mt-3 flex flex-col items-end">
      <div className="max-w-[85%] min-w-0 rounded-2xl bg-primary px-3 py-2 text-primary-foreground [--bubble-inset:rgb(0_0_0/0.18)] md:max-w-[70%]">
        {item.quoted ? <Quote type={item.quoted.type} body={item.quoted.body} onPrimary /> : null}
        {item.file ? (
          <FileCard
            href={null}
            message={{
              type: "document",
              media: {
                fileName: item.kind === "voice" ? "Voice message" : item.file.name,
                size: item.file.size,
                mimetype: item.file.type,
                width: null,
                height: null,
                seconds: item.seconds,
              },
            }}
          />
        ) : null}
        {item.text ? <MessageText text={item.text} /> : null}
        <p className="mt-0.5 flex items-center justify-end gap-1 text-xs">
          <time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time>
          <StatusTicks status={item.error ? "failed" : "pending"} onPrimary />
        </p>
      </div>
      {item.error ? (
        <div role="alert" className="mt-1 flex flex-wrap items-center justify-end gap-2 px-3 text-sm text-destructive">
          <span>Not sent. {item.error}</span>
          <Button variant="outline" size="sm" onClick={() => void resend(item).then(onSent)}>
            Send again
          </Button>
          <Button variant="ghost" size="sm" onClick={() => discard(item.clientId)}>
            Discard
          </Button>
        </div>
      ) : null}
    </div>
  )
}
