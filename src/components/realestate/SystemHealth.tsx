'use client'

// Settings → System health (the admin only): is everything the CRM depends on
// working? Problems first, each with what to do about it.

import { useCallback, useEffect, useState } from 'react'
import { systemHealthAction } from '@/lib/crm-actions'
import { formatDateTime } from '@/lib/dubai-time'
import { ago, HEALTH_LABELS, healthHeadline, type HealthReport, type HealthState } from '@/lib/system-health'
import { btn, ErrorText, Pill } from './ui'

const TONE: Record<HealthState, 'green' | 'amber' | 'red' | 'neutral'> = {
  ok: 'green',
  warning: 'amber',
  problem: 'red',
  off: 'neutral',
}

export function SystemHealth() {
  const [report, setReport] = useState<HealthReport | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const check = useCallback(async () => {
    setBusy(true)
    setError('')
    const result = await systemHealthAction()
    setBusy(false)
    if (result.ok) setReport(result.data)
    else setError(result.error)
  }, [])

  useEffect(() => {
    void check()
  }, [check])

  return (
    <section className="ui-scope flex flex-col gap-3" aria-label="System health">
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto text-sm font-semibold">
          {report ? healthHeadline(report.checks) : busy ? 'Checking…' : ''}
          {report && (
            <small className="ml-2 font-normal !text-[var(--ui-muted)]">Checked {ago(report.checkedISO)}</small>
          )}
        </p>
        <button type="button" className={btn.secondary} disabled={busy} onClick={() => void check()}>
          {busy ? 'Checking…' : 'Check again'}
        </button>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      {!report && !error && (
        <ul className="flex flex-col gap-2" aria-hidden="true">
          {[0, 1, 2, 3].map((item) => (
            <li key={item} className="skeleton-block h-14 rounded-lg" />
          ))}
        </ul>
      )}
      {report && (
        <ul className="flex flex-col divide-y divide-[var(--ui-line)] rounded-lg border border-[var(--ui-line)]">
          {report.checks.map((item) => (
            <li key={item.id} className="flex flex-col gap-1 px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="mr-auto text-sm">{item.name}</strong>
                <Pill tone={TONE[item.state]}>{HEALTH_LABELS[item.state]}</Pill>
              </div>
              <p className="text-xs">{item.summary}</p>
              {item.state !== 'ok' && item.fix && <p className="text-xs !text-[var(--ui-muted)]">What to do: {item.fix}</p>}
              {item.state === 'ok' && item.lastErrorISO && item.lastError && (
                <p className="text-xs !text-[var(--ui-muted)]">
                  Last problem {formatDateTime(item.lastErrorISO)}: {item.lastError}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs !text-[var(--ui-muted)]">
        Only settings’ names are shown here, never their values. Each check runs on this server when you open the page.
      </p>
    </section>
  )
}
