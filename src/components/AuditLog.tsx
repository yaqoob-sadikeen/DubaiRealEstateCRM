'use client'

import { useCallback, useEffect, useState } from 'react'
import type { AuditItem } from '@/app/(frontend)/actions'
import { loadAuditLogAction } from '@/lib/crm-actions'
import { formatDateTime } from '@/lib/dubai-time'
import { ListSkeleton } from './Skeleton'

const CATEGORIES: Array<[string, string]> = [
  ['', 'Everything'],
  ['auth', 'Sign-ins'],
  ['lead', 'Leads'],
  ['deal', 'Deals'],
  ['property', 'Properties'],
  ['viewing', 'Viewings'],
  ['document', 'Documents'],
  ['staff', 'Staff'],
  ['task', 'Tasks'],
]

const FIELD_LABELS: Record<string, string> = {
  nextFollowUp: 'Next follow-up',
  budgetMin: 'Min budget',
  lostReason: 'Lost reason',
  teamId: 'Team',
  whatsapp: 'WhatsApp',
}

const show = (value: unknown) => {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return formatDateTime(value)
  return String(value)
}

const label = (field: string) =>
  FIELD_LABELS[field] ?? field.charAt(0).toUpperCase() + field.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase()

/** Admin view of who did what, newest first. Works on desktop and mobile. */
export function AuditLog() {
  const [category, setCategory] = useState('')
  const [items, setItems] = useState<AuditItem[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  const load = useCallback(
    async (before: string | null) => {
      setLoading(true)
      const result = await loadAuditLogAction({ before, category })
      setLoading(false)
      if (!result.ok) return setError(result.error)
      setError('')
      setItems((current) => (before ? [...current, ...result.data.items] : result.data.items))
      setNext(result.data.next)
    },
    [category],
  )
  useEffect(() => {
    void load(null)
  }, [load])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter the audit log">
        {CATEGORIES.map(([value, text]) => (
          <button
            key={value}
            role="tab"
            aria-selected={category === value}
            onClick={() => setCategory(value)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${
              category === value
                ? 'border-[#711323] bg-[#711323] text-white'
                : 'border-[var(--line,#dfe3ea)] text-inherit'
            }`}
          >
            {text}
          </button>
        ))}
      </div>
      <p className="text-xs opacity-70">
        A permanent record of sign-ins, lead changes, assignments, archiving, imports, document uploads and every
        time a client document is opened.
      </p>
      {error && (
        <p role="alert" className="text-sm text-[var(--tone-red-fg)]">
          {error}
        </p>
      )}
      {!loading && !error && items.length === 0 && <p className="py-6 text-center text-sm opacity-70">Nothing recorded yet.</p>}
      <ol className="flex flex-col">
        {items.map((item) => (
          <li key={item.id} className="border-b border-[var(--line,#e7e9ee)] py-2.5 last:border-0">
            <button
              className="flex w-full items-start gap-3 text-left"
              onClick={() => setOpen(open === item.id ? null : item.id)}
              aria-expanded={item.changes ? open === item.id : undefined}
            >
              <span className="min-w-0 flex-1">
                <strong className="block text-[length:calc(13px*var(--text-scale))] font-semibold">{item.summary}</strong>
                <small className="text-[length:calc(11px*var(--text-scale))] opacity-70">
                  {item.actor} · {formatDateTime(item.at)}
                </small>
              </span>
              {item.changes && <span className="text-[length:calc(11px*var(--text-scale))] font-semibold opacity-70">{open === item.id ? 'Hide' : 'Details'}</span>}
            </button>
            {open === item.id && item.changes && (
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-black/5 p-2 text-[length:calc(12px*var(--text-scale))]">
                {Object.entries(item.changes).map(([field, [before, after]]) => (
                  <div key={field} className="contents">
                    <dt className="font-semibold">{label(field)}</dt>
                    <dd>
                      {show(before)} → {show(after)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ol>
      {loading && <ListSkeleton rows={5} label="Loading the audit log" />}
      {next && !loading && (
        <button className="self-center rounded-lg border px-4 py-2 text-xs font-semibold" onClick={() => void load(next)}>
          Load more
        </button>
      )}
    </div>
  )
}
