"use client"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

type SubmitButtonProps = React.ComponentProps<typeof Button> & { pending: boolean }

/** Keeps its width and stays focusable while it works; a second press does nothing. */
export function SubmitButton({ pending, children, onClick, ...props }: SubmitButtonProps) {
  return (
    <Button
      type="submit"
      aria-disabled={pending}
      onClick={(event) => (pending ? event.preventDefault() : onClick?.(event))}
      {...props}
    >
      {pending ? <Spinner /> : null}
      {children}
    </Button>
  )
}
