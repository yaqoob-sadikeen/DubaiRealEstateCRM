'use client'

import { useEffect, useState } from 'react'
import type { CalendarLinkStatus } from '@/app/(frontend)/calendar-actions'
import { calendarLinkStatusAction, createCalendarLinkAction, revokeCalendarLinkAction } from '@/lib/crm-actions'
import { formatRelative } from '@/lib/dubai-time'
import { btn, ErrorText } from './ui'
import { ListSkeleton } from '../Skeleton'
import { confirmAction } from '@/components/confirm'

/**
 * Settings → Calendar (desktop and phone): a private link that Google, Apple or
 * Outlook Calendar subscribes to, so the viewings this person runs appear in
 * their calendar and stay up to date. The link is shown once; only a hash is kept.
 */
export function CalendarLink({ demo = false }: { demo?: boolean }) {
  const [status, setStatus] = useState<CalendarLinkStatus | null>(null)
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (demo) return setStatus({ active: false, createdAt: null, lastReadAt: null })
    void calendarLinkStatusAction().then((result) => (result.ok ? setStatus(result.data) : setError(result.error)))
  }, [demo])

  const make = async () => {
    if (status?.active && !(await confirmAction({ title: 'Make a new calendar link?', message: 'The old one stops working, so calendars using it stop updating.', confirmLabel: 'Make new link', danger: true }))) return
    setBusy(true)
    setError('')
    const result = await createCalendarLinkAction()
    setBusy(false)
    if (!result.ok) return setError(result.error)
    setLink(`${window.location.origin}/api/calendar/${result.data.token}.ics`)
    setStatus({ active: true, createdAt: new Date().toISOString(), lastReadAt: null })
  }
  const turnOff = async () => {
    if (!(await confirmAction({ title: 'Turn off your calendar link?', message: 'Viewings stop appearing in calendars that use it.', confirmLabel: 'Turn off', danger: true }))) return
    setBusy(true)
    const result = await revokeCalendarLinkAction()
    setBusy(false)
    if (!result.ok) return setError(result.error)
    setLink('')
    setStatus({ active: false, createdAt: null, lastReadAt: null })
  }
  const copy = async () => {
    await navigator.clipboard.writeText(link).catch(() => undefined)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  const webcal = link.replace(/^https?:/, 'webcal:')

  return (
    <section className="ui-scope calendar-link flex flex-col gap-3" aria-label="Calendar link">
      <p className="text-sm">
        See the viewings you run in Google, Apple or Outlook Calendar. They update by themselves, about once an hour, as
        viewings are booked, moved or cancelled.
      </p>
      <p className="text-xs !text-[var(--ui-muted)]">
        The calendar shows the time, the property and the client’s name, never notes or budgets. Anyone with the link can
        see these viewings, so keep it to yourself.
      </p>
      {demo ? (
        <p className="rounded-lg bg-[var(--ui-soft)] p-3 text-xs">Calendar links need a real account; demo data stays in this browser.</p>
      ) : !status ? (
        !error && <ListSkeleton rows={1} label="Loading your calendar link" />
      ) : (
        <>
          {status.active && !link && (
            <p className="text-xs">
              Your calendar link is on
              {status.lastReadAt ? `; your calendar last checked it ${formatRelative(status.lastReadAt).toLowerCase()}` : ', but no calendar has read it yet'}.
              For safety it can’t be shown again: make a new one if you need it.
            </p>
          )}
          {link && (
            <div className="flex flex-col gap-2 rounded-lg border border-[var(--ui-line)] p-3">
              <span className="text-xs font-semibold">Your private calendar link (shown once)</span>
              <code className="break-all rounded bg-[var(--ui-soft)] p-2 text-[length:calc(11px*var(--text-scale))]" aria-label="Calendar link">
                {link}
              </code>
              <div className="flex flex-wrap gap-1.5">
                <button className={btn.small} onClick={() => void copy()}>
                  {copied ? 'Copied' : 'Copy link'}
                </button>
                <a
                  className={btn.small}
                  href={`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Add to Google Calendar
                </a>
                <a className={btn.small} href={webcal}>
                  Apple / Outlook
                </a>
              </div>
              <p className="text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">
                Outlook on the web: Add calendar → Subscribe from web, then paste the link.
              </p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button className={btn.primary} disabled={busy} onClick={() => void make()}>
              {status.active ? 'Make a new link' : 'Make my calendar link'}
            </button>
            {status.active && (
              <button className={btn.secondary} disabled={busy} onClick={() => void turnOff()}>
                Turn off
              </button>
            )}
          </div>
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </section>
  )
}
