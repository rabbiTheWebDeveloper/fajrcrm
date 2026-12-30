import { Fragment } from "react"

const LINK = /(https?:\/\/[^\s<>"]+[^\s<>"'.,;:!?)\]}])/g
/** WhatsApp's own marks: *bold*, _italic_, ~strike~. Only around whole words, as WhatsApp does it. */
const STYLE = /(?<![\p{L}\p{N}])([*_~])(?=\S)([^\n]*?\S)\1(?![\p{L}\p{N}])/gu
const tags = { "*": "strong", _: "em", "~": "s" } as const

function Styled({ text }: { text: string }) {
  const parts: React.ReactNode[] = []
  let end = 0
  for (const match of text.matchAll(STYLE)) {
    const Tag = tags[match[1] as keyof typeof tags]
    parts.push(text.slice(end, match.index), <Tag key={match.index}>{match[2]}</Tag>)
    end = match.index + match[0].length
  }
  return (
    <>
      {parts}
      {text.slice(end)}
    </>
  )
}

export function MessageText({ text }: { text: string }) {
  return (
    <p dir="auto" className="wrap-anywhere whitespace-pre-wrap">
      {text.split(LINK).map((part, index) =>
        index % 2 === 1 ? (
          <a key={index} href={part} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            {part}
          </a>
        ) : (
          <Fragment key={index}>
            <Styled text={part} />
          </Fragment>
        )
      )}
    </p>
  )
}
