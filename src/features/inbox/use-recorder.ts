"use client"

import { useCallback, useEffect, useRef, useState } from "react"

export type Recording = { file: File; seconds: number }

/** Records a voice message with the microphone. The server turns it into WhatsApp's own format. */
export function useRecorder() {
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [seconds, setSeconds] = useState(0)
  const recorder = useRef<MediaRecorder | null>(null)

  const release = useCallback(() => {
    recorder.current?.stream.getTracks().forEach((track) => track.stop())
    recorder.current = null
    setStartedAt(null)
    setSeconds(0)
  }, [])

  useEffect(() => {
    if (startedAt === null) return
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 250)
    return () => clearInterval(timer)
  }, [startedAt])

  // Leaving the chat turns the microphone off.
  useEffect(() => release, [release])

  async function start(): Promise<string | null> {
    if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") return "This browser can't record voice messages."
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((item) =>
        MediaRecorder.isTypeSupported(item)
      )
      recorder.current = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
      recorder.current.start()
      setStartedAt(Date.now())
      return null
    } catch {
      release()
      return "The microphone is blocked. Allow it in the browser's address bar, then try again."
    }
  }

  function finish(): Promise<Recording | null> {
    const current = recorder.current
    if (!current || startedAt === null) return Promise.resolve(null)
    const length = (Date.now() - startedAt) / 1000
    return new Promise((resolve) => {
      const chunks: Blob[] = []
      current.ondataavailable = (event) => chunks.push(event.data)
      current.onstop = () => {
        const type = current.mimeType.split(";")[0] || "audio/webm"
        const file = new File(chunks, `voice.${type.split("/")[1]}`, { type })
        release()
        resolve(length < 1 || file.size === 0 ? null : { file, seconds: Math.round(length) })
      }
      current.stop()
    })
  }

  return { isRecording: startedAt !== null, seconds, start, finish, cancel: release }
}
