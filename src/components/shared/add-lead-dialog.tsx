"use client"

import { useId, useState } from "react"
import { toast } from "sonner"
import useSWR, { useSWRConfig } from "swr"

import { FormError } from "@/components/shared/form-error"
import { FormField } from "@/components/shared/form-field"
import { SubmitButton } from "@/components/shared/submit-button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { erpLeadKey, useErpLead } from "@/hooks/use-erp-lead"
import { request, sendJson } from "@/lib/fetcher"
import { formatPhone, normalizePhone } from "@/lib/phone"
import type { Choice, ErpLeadOptions } from "@/service/erp"

type Prefill = { phone?: string | null; name?: string; email?: string; source?: string; conversationId?: string }
type AddLeadDialogProps = { prefill?: Prefill; onAdded: () => void; children: React.ReactNode }

const NOBODY = "nobody"

export function AddLeadDialog({ prefill = {}, onAdded, children }: AddLeadDialogProps) {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent>
        <AddLeadForm
          prefill={prefill}
          onAdded={() => {
            setOpen(false)
            onAdded()
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

function AddLeadForm({ prefill, onAdded }: { prefill: Prefill; onAdded: () => void }) {
  const { data: options, error: optionsError } = useSWR("/api/leads/options", request<ErpLeadOptions>, { revalidateOnFocus: false })
  const [phone, setPhone] = useState(prefill.phone ?? null)
  const [problems, setProblems] = useState<{ phone?: string; source?: string; form?: string }>({})
  const [pending, setPending] = useState(false)
  const existing = useErpLead(phone).data?.lead
  const { mutate } = useSWRConfig()

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? "").trim()
    const digits = normalizePhone(text("phone"))
    const missing = {
      phone: digits ? undefined : "Enter a number like 01712345678, or with + and country code.",
      source: text("source") ? undefined : "Choose where this lead came from.",
    }
    setProblems(missing)
    if (!digits || missing.source) return

    setPending(true)
    try {
      const inCharge = text("inCharge")
      const { message } = await sendJson<{ message: string }>("/api/leads", "POST", {
        phone: text("phone"),
        source: text("source"),
        name: text("name"),
        email: text("email"),
        note: text("note"),
        inChargeId: inCharge && inCharge !== NOBODY ? inCharge : null,
        conversationId: prefill.conversationId,
      })
      // Whoever asked about this number before was told that it is not a lead.
      void mutate(erpLeadKey(digits))
      toast(message)
      onAdded()
    } catch (reason) {
      setProblems({ form: reason instanceof Error ? reason.message : "Something went wrong. Try again." })
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Add lead</DialogTitle>
        <DialogDescription>Saved in the ERP, where the whole team sees it.</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <FormError>{problems.form ?? (optionsError instanceof Error ? optionsError.message : undefined)}</FormError>
        <FormField
          label="Phone number"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          defaultValue={prefill.phone ? formatPhone(prefill.phone) : ""}
          error={problems.phone}
          onChange={() => setProblems((current) => ({ ...current, phone: undefined }))}
          onBlur={(event) => setPhone(normalizePhone(event.target.value))}
        />
        {existing ? (
          <p role="status" className="rounded-lg bg-muted p-3 text-sm">
            Already a lead: {existing.name || existing.phone}, {existing.statusLabel},{" "}
            {existing.inCharge ? `with ${existing.inCharge}` : "nobody in charge"}. Adding again only notes that they applied again.
          </p>
        ) : null}
        <SelectField
          label="Source"
          name="source"
          placeholder="Where did they come from?"
          defaultValue={prefill.source}
          options={options?.sources}
          error={problems.source}
          onChange={() => setProblems((current) => ({ ...current, source: undefined }))}
        />
        <FormField label="Name (optional)" name="name" autoComplete="off" maxLength={120} defaultValue={prefill.name} />
        <FormField label="Email (optional)" name="email" type="email" autoComplete="off" maxLength={120} defaultValue={prefill.email} />
        <SelectField
          label="In charge"
          name="inCharge"
          defaultValue={NOBODY}
          options={options && [{ value: NOBODY, label: "Nobody yet" }, ...options.people]}
        />
        <NoteField />
      </FieldGroup>
      <DialogFooter>
        <SubmitButton pending={pending}>{existing ? "Note as applied again" : "Add lead"}</SubmitButton>
      </DialogFooter>
    </form>
  )
}

type SelectFieldProps = {
  label: string
  name: string
  placeholder?: string
  defaultValue?: string
  /** Undefined while they load. */
  options?: Choice[]
  error?: string
  onChange?: () => void
}

function SelectField({ label, name, placeholder, defaultValue, options, error, onChange }: SelectFieldProps) {
  const id = useId()
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {/* The key makes the default apply once its option exists. */}
      <Select
        key={options ? "ready" : "loading"}
        name={name}
        defaultValue={options ? defaultValue : undefined}
        disabled={!options}
        onValueChange={onChange}
      >
        <SelectTrigger id={id} className="w-full" aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}>
          <SelectValue placeholder={options ? placeholder : "Loading"} />
        </SelectTrigger>
        <SelectContent>
          {options?.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </Field>
  )
}

function NoteField() {
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>Fees or note (optional)</FieldLabel>
      <Textarea id={id} name="note" maxLength={1000} rows={2} />
    </Field>
  )
}
