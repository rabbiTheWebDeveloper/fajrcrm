import "server-only"

import nodemailer from "nodemailer"

import { siteConfig } from "@/config/site"

export const isMailReady = () => Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD)

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`)

type Mail = {
  to: string
  subject: string
  /** One paragraph each. */
  lines: string[]
  /** Shown large, between the first line and the rest. */
  code?: string
}

async function send({ to, subject, lines, code }: Mail): Promise<void> {
  const [first, ...rest] = lines
  const paragraph = (line: string) => `<p style="margin:0 0 16px">${escapeHtml(line)}</p>`
  await nodemailer
    .createTransport({
      service: "gmail",
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
      connectionTimeout: 10_000,
      socketTimeout: 20_000,
    })
    .sendMail({
      from: { name: siteConfig.name, address: process.env.GMAIL_USER ?? "" },
      to,
      subject,
      text: [first, ...(code ? [code] : []), ...rest].join("\n\n"),
      html: `<div style="max-width:480px;margin:0 auto;padding:24px;font:16px/1.5 -apple-system,'Segoe UI',Arial,sans-serif">
${paragraph(first)}
${code ? `<p style="margin:0 0 16px;font-size:32px;font-weight:700;letter-spacing:6px">${escapeHtml(code)}</p>` : ""}
${rest.map(paragraph).join("\n")}
</div>`,
    })
}

export function sendResetCode({ to, name, code, minutes }: { to: string; name: string; code: string; minutes: number }) {
  return send({
    to,
    subject: `${siteConfig.name}: your password code`,
    code,
    lines: [
      `Hello ${name}, enter this code to set a new password:`,
      `It works for ${minutes} minutes. Do not give it to anyone, also not to a teammate.`,
      "You did not ask for it? Then ignore this email. Your password stays the same.",
    ],
  })
}

export function sendPasswordChanged({ to, name }: { to: string; name: string }) {
  return send({
    to,
    subject: `${siteConfig.name}: your password was changed`,
    lines: [
      `Hello ${name}, a new password was set for your account with a code from this mailbox.`,
      "That was not you? Tell a super admin at once, and change the password of this mailbox.",
    ],
  })
}
