'use client'

import { useState } from 'react'
import type { Lead } from '@/data/mockData'
import { mergeLeadsAction } from '@/lib/crm-actions'
import { formatRelative } from '@/lib/dubai-time'
import { duplicateReason, duplicatesOf } from '@/lib/lead-merge'
import { btn, Dialog, ErrorText } from './ui'

/** "Just now" → "just now", "Yesterday" → "yesterday"; "8 Dec" stays. */
const lowerFirst = (text: string) => (/^\d/.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1))

/**
 * "Possible duplicate" on a lead's page: other leads with the same phone,
 * WhatsApp number or email. Managers and the admin can merge one into this lead
 * (everything moves here and the duplicate is archived). Desktop and phone.
 */
export function DuplicateLeads({
  lead,
  leads,
  canMerge,
  onMerged,
}: {
  lead: Lead
  leads: Lead[]
  canMerge: boolean
  /** After a merge: the kept lead as saved, and the id of the lead merged into it. */
  onMerged: (lead: Lead, duplicateId: Lead['id']) => void
}) {
  const [merging, setMerging] = useState<Lead | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const duplicates = duplicatesOf(lead, leads)
  if (duplicates.length === 0) return null

  const merge = async () => {
    if (!merging) return
    setSaving(true)
    setError('')
    const result = await mergeLeadsAction(String(lead.id), String(merging.id))
    setSaving(false)
    if (!result.ok) return setError(result.error)
    const duplicateId = merging.id
    setMerging(null)
    onMerged(result.data.lead, duplicateId)
  }

  return (
    <section
      className="ui-scope duplicate-leads flex flex-col gap-2 rounded-xl border border-[var(--tone-amber-line)] bg-[var(--tone-amber-bg)] p-3"
      aria-label="Possible duplicates"
    >
      <strong className="text-xs !text-[var(--tone-amber-fg)]">
        Possible duplicate{duplicates.length > 1 ? 's' : ''} of this lead
      </strong>
      <ul className="flex flex-col gap-2">
        {duplicates.map((other) => (
          <li key={other.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--ui-surface)] p-2.5">
            <span className="min-w-0 text-xs">
              <strong className="block text-sm">{other.name}</strong>
              <span className="!text-[var(--ui-muted)]">
                {duplicateReason(lead, other)} · {other.source} · {other.stage} · {other.agent}
                {other.createdAtISO ? ` · added ${lowerFirst(formatRelative(other.createdAtISO))}` : ''}
              </span>
            </span>
            {canMerge && (
              <button className={btn.small} onClick={() => setMerging(other)} aria-label={`Merge ${other.name} into this lead`}>
                Merge into this lead
              </button>
            )}
          </li>
        ))}
      </ul>
      {!canMerge && <p className="text-[length:calc(11px*var(--text-scale))] !text-[var(--tone-amber-fg)]">Ask your manager to merge them.</p>}
      {merging && (
        <Dialog
          title="Merge duplicate lead"
          onClose={() => setMerging(null)}
          footer={
            <>
              <button className={btn.secondary} onClick={() => setMerging(null)}>
                Cancel
              </button>
              <button className={btn.primary} disabled={saving} onClick={() => void merge()}>
                {saving ? 'Merging…' : 'Merge leads'}
              </button>
            </>
          }
        >
          <div className="flex flex-col gap-3 text-sm">
            <p>
              <strong>{merging.name}</strong> ({merging.source}, {merging.stage}) will be merged into{' '}
              <strong>{lead.name}</strong>.
            </p>
            <ul className="list-disc pl-5 text-xs !text-[var(--ui-muted)]">
              <li>Its timeline, tasks, documents, properties, viewings, deals and WhatsApp messages move to {lead.name}.</li>
              <li>Details missing here (email, area, budget…) are filled in from it.</li>
              <li>The stage becomes the furthest of the two; a live deal makes it Won.</li>
              <li>The duplicate is archived, not deleted, so it stays on record.</li>
            </ul>
            {error && <ErrorText>{error}</ErrorText>}
          </div>
        </Dialog>
      )}
    </section>
  )
}
