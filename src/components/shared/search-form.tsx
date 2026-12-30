import { SearchIcon } from "lucide-react"
import Form from "next/form"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

type SearchFormProps = { action: string; label: string; query: string }

/** Keeps the search in the URL, so it survives a reload and works with Back. */
export function SearchForm({ action, label, query }: SearchFormProps) {
  return (
    <Form action={action} role="search" className="flex w-full max-w-md gap-2">
      <Input key={query} name="q" type="search" aria-label={label} placeholder={label} defaultValue={query} className="h-9" />
      <Button type="submit" variant="outline" size="lg">
        <SearchIcon />
        Search
      </Button>
    </Form>
  )
}
