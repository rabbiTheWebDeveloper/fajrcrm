import { describe, expect, it } from "vitest"

import { parseContent, parseMessage, statusesBefore, type ParsedMessage, type RawMessage } from "./parse"

const base = (over: Partial<RawMessage> = {}): RawMessage => ({
  key: { id: "A1", fromMe: false, remoteJid: "8801700000001@s.whatsapp.net" },
  pushName: "Karim",
  message: { conversation: "Assalamu alaikum" },
  messageTimestamp: 1_767_000_000,
  ...over,
})

describe("parseMessage", () => {
  it("reads a customer text message", () => {
    expect(parseMessage(base())).toMatchObject({
      kind: "message",
      keyId: "A1",
      jid: "8801700000001@s.whatsapp.net",
      altJid: null,
      fromMe: false,
      pushName: "Karim",
      type: "text",
      body: "Assalamu alaikum",
      status: null,
      sentAt: new Date(1_767_000_000_000),
    })
  })

  it("keeps both addresses when WhatsApp hides the number", () => {
    const parsed = parseMessage(
      base({ key: { id: "A2", fromMe: false, remoteJid: "111222333@lid", remoteJidAlt: "8801700000001:7@s.whatsapp.net" } })
    )
    expect(parsed).toMatchObject({ jid: "111222333@lid", altJid: "8801700000001@s.whatsapp.net" })
  })

  it.each(["120363000000@g.us", "status@broadcast", "123@newsletter", "0@s.whatsapp.net"])("ignores %s", (remoteJid) => {
    expect(parseMessage(base({ key: { id: "A3", remoteJid } }))).toBeNull()
  })

  it.each([
    [{ protocolMessage: { type: 3 } }],
    [{ messageContextInfo: {}, senderKeyDistributionMessage: { groupId: "x" } }],
    [{ albumMessage: { expectedImageCount: 3 } }],
    [{}],
    [null],
  ])("ignores housekeeping message %j", (message) => {
    expect(parseMessage(base({ message }))).toBeNull()
  })

  it("reads our own message and its best known status, without the server's placeholder name", () => {
    const parsed = parseMessage(
      base({
        key: { id: "A4", fromMe: true, remoteJid: "8801700000001@s.whatsapp.net" },
        pushName: "Você",
        status: "SERVER_ACK",
        MessageUpdate: [{ status: "READ" }, { status: "DELIVERY_ACK" }],
      })
    )
    expect(parsed).toMatchObject({ fromMe: true, pushName: "", status: "read" })
  })

  it("reads media details, including long numbers and wrapped documents", () => {
    const image = parseMessage(
      base({
        message: { imageMessage: { mimetype: "image/jpeg", caption: "Receipt", width: 900, height: 1600, fileLength: { low: 2048, high: 0 } } },
      })
    ) as ParsedMessage
    expect(image).toMatchObject({ type: "image", body: "Receipt", media: { size: 2048, width: 900, height: 1600 } })

    const document = parseContent({
      documentWithCaptionMessage: { message: { documentMessage: { fileName: "form.pdf", mimetype: "application/pdf" } } },
    })
    expect(document).toMatchObject({ type: "document", media: { fileName: "form.pdf" } })
  })

  it("reads an image sent as part of an album", () => {
    expect(parseContent({ associatedChildMessage: { message: { imageMessage: { mimetype: "image/jpeg" } } } })?.type).toBe("image")
  })

  it("reads a reply with the message it quotes", () => {
    const parsed = parseMessage(base({ contextInfo: { stanzaId: "Q1", quotedMessage: { conversation: "How much?" } } }))
    expect(parsed).toMatchObject({ quoted: { keyId: "Q1", type: "text", body: "How much?" } })
  })

  it("reads a reaction and a removed reaction", () => {
    const reaction = (text: string) => parseMessage(base({ message: { reactionMessage: { key: { id: "T1" }, text } } }))
    expect(reaction("❤️")).toEqual({ kind: "reaction", targetKeyId: "T1", fromMe: false, emoji: "❤️" })
    expect(reaction("")).toMatchObject({ emoji: null })
  })

  it("marks real but unknown content as unsupported instead of dropping it", () => {
    expect(parseContent({ orderMessage: { id: 1 } })).toMatchObject({ type: "unsupported" })
  })
})

describe("statusesBefore", () => {
  it("never lets a late update move a status back", () => {
    expect(statusesBefore("delivered")).not.toContain("read")
    expect(statusesBefore("read")).toContain("delivered")
    expect(statusesBefore("failed")).toEqual(["pending"])
  })
})
