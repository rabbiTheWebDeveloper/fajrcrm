import { SearchIcon } from "lucide-react"
import Form from "next/form"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

type SearchFormProps = {
  action: string
  label: string
  query: string
  /** Other choices in the URL that a new search must not reset. */
  keep?: Record<string, string>
}

/** Keeps the search in the URL, so it survives a reload and works with Back. */
export function SearchForm({ action, label, query, keep = {} }: SearchFormProps) {
  return (
    <Form action={action} role="search" className="flex w-full max-w-md gap-2">
      {Object.entries(keep).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Input key={query} name="q" type="search" aria-label={label} placeholder={label} defaultValue={query} className="h-9" />
      <Button type="submit" variant="outline" size="lg">
        <SearchIcon />
        Search
      </Button>
    </Form>
  )
}
