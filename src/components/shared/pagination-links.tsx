import Link from "next/link"

import { Button } from "@/components/ui/button"

type PaginationLinksProps = { path: string; params: Record<string, string>; page: number; pages: number }

export function PaginationLinks({ path, params, page, pages }: PaginationLinksProps) {
  if (pages <= 1) return null
  const href = (target: number) => `${path}?${new URLSearchParams({ ...params, page: String(target) })}`

  return (
    <nav aria-label="Pages" className="flex items-center justify-center gap-3 text-sm">
      {page > 1 ? (
        <Button asChild variant="outline">
          <Link href={href(page - 1)}>Previous</Link>
        </Button>
      ) : null}
      <span className="text-muted-foreground tabular-nums">
        Page {page} of {pages}
      </span>
      {page < pages ? (
        <Button asChild variant="outline">
          <Link href={href(page + 1)}>Next</Link>
        </Button>
      ) : null}
    </nav>
  )
}
