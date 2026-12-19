'use client'

import { useEffect, useState } from 'react'
import type { Lead } from '@/data/mockData'
import { listArchivedLeadsAction, restoreLeadAction } from '@/lib/crm-actions'
import type { ArchivedLead } from '@/lib/crm-types'
import { formatDateTime } from '@/lib/dubai-time'
import { btn, ErrorText, Pill } from './ui'

/**
 * Archived leads (managers see their team's, the admin everyone's), with
 * Restore to bring one back to every list with its history. Duplicates archived
 * by a merge are shown for the record but cannot be restored. Desktop and phone.
 */
export function ArchivedLeads({ onRestored }: { onRestored: (lead: Lead) => void }) {
  const [items, setItems] = useState<ArchivedLead[] | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [restoring, setRestoring] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void listArchivedLeadsAction().then((result) => {
      if (!live) return
      if (result.ok) setItems(result.data)
      else {
        setItems([])
        setError(result.error)
      }
    })
    return () => {
      live = false
    }
  }, [])

  const restore = async (item: ArchivedLead) => {
    setRestoring(item.id)
    setError('')
    const result = await restoreLeadAction(item.id)
    setRestoring(null)
    if (!result.ok) return setError(result.error)
    setItems((current) => (current ?? []).filter((other) => other.id !== item.id))
    onRestored(result.data)
  }

  const text = query.trim().toLowerCase()
  const digits = query.replace(/\D/g, '')
  const shown = (items ?? []).filter(
    (item) =>
      !text ||
      item.name.toLowerCase().includes(text) ||
      (digits.length >= 3 && item.phone.replace(/\D/g, '').includes(digits)),
  )

  return (
    <section className="ui-scope archived-leads flex flex-col gap-3" aria-label="Archived leads">
      <p className="text-xs !text-[var(--ui-muted)]">
        Archived leads are hidden from every list, report and reminder, but nothing is deleted. Restore one to bring it
        back with its timeline, tasks and documents.
      </p>
      {items && items.length > 0 && (
        <input
          className="rounded-lg border border-[var(--ui-line)] bg-[var(--ui-surface)] px-3 py-2 text-sm"
          placeholder="Search by name or phone..."
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Search archived leads"
        />
      )}
      {error && <ErrorText>{error}</ErrorText>}
      {items === null && <p className="text-sm !text-[var(--ui-muted)]">Loading archived leads…</p>}
      {items && items.length === 0 && !error && (
        <p className="rounded-lg bg-[var(--ui-soft)] p-4 text-center text-sm !text-[var(--ui-muted)]">
          No archived leads.
        </p>
      )}
      {items && items.length > 0 && shown.length === 0 && (
        <p className="text-sm !text-[var(--ui-muted)]">No archived leads match “{query}”.</p>
      )}
      {shown.length > 0 && (
        <ul className="flex flex-col divide-y divide-[var(--ui-line)] rounded-xl border border-[var(--ui-line)]">
          {shown.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span className="min-w-0 text-xs">
                <strong className="block text-sm">{item.name}</strong>
                <span className="block !text-[var(--ui-muted)]">
                  {item.phone} · {item.source} · {item.stage} · {item.agent}
                </span>
                <span className="block !text-[var(--ui-muted)]">
                  Archived {formatDateTime(item.archivedAtISO)}
                  {item.archivedBy ? ` by ${item.archivedBy}` : ''}
                </span>
              </span>
              {item.mergedInto ? (
                <Pill>Merged into {item.mergedInto}</Pill>
              ) : (
                <button
                  className={btn.small}
                  disabled={restoring !== null}
                  onClick={() => void restore(item)}
                  aria-label={`Restore ${item.name}`}
                >
                  {restoring === item.id ? 'Restoring…' : 'Restore'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
