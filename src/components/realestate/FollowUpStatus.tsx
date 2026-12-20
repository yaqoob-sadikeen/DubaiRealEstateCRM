'use client'

// The automatic follow-up line on a lead's page (desktop and phone): what's next
// and when, with "Stop" (or "Restart" once stopped).

import { useState } from 'react'
import type { Lead } from '@/data/mockData'
import { stopFollowUpsAction } from '@/lib/crm-actions'
import { formatDateTime } from '@/lib/dubai-time'
import { sequenceLine, sequenceState, STOPPED, type FollowUpSequence } from '@/lib/follow-up-sequence'

export function FollowUpStatus({
  lead,
  sequence,
  done,
  onChanged,
}: {
  lead: Lead
  sequence: FollowUpSequence | null | undefined
  /** Steps already done for this lead (from the lead's details); undefined while loading. */
  done: string[] | undefined
  onChanged: (done: string[]) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!sequence || !done) return null
  const state = sequenceState(
    sequence,
    {
      stage: lead.stage,
      firstContact: lead.firstContactISO ? new Date(lead.firstContactISO) : null,
      lastReply: lead.lastReplyISO ? new Date(lead.lastReplyISO) : null,
    },
    new Set(done),
  )
  const line = sequenceLine(state, (at) => (at.getTime() <= Date.now() ? 'due now' : formatDateTime(at.toISOString())))
  if (!line) return null
  const change = async (stop: boolean) => {
    setBusy(true)
    setError('')
    const result = await stopFollowUpsAction(String(lead.id), stop)
    setBusy(false)
    if (!result.ok) return setError(result.error)
    onChanged(result.data)
  }
  return (
    <p className="ui-scope follow-up-status" role="status">
      <span>{line}</span>
      {state.state === 'active' && (
        <button type="button" className="follow-up-status__btn" disabled={busy} onClick={() => void change(true)}>
          {busy ? 'Stopping…' : 'Stop'}
        </button>
      )}
      {state.state === 'stopped' && done.includes(STOPPED) && (
        <button type="button" className="follow-up-status__btn" disabled={busy} onClick={() => void change(false)}>
          {busy ? 'Restarting…' : 'Restart'}
        </button>
      )}
      {error && <span className="follow-up-status__error">{error}</span>}
    </p>
  )
}
