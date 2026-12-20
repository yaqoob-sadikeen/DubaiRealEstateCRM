'use client'

import { useEffect, useState } from 'react'
import type { EmailSetup } from '@/app/(frontend)/email-actions'
import { emailSetupAction, saveEmailTemplatesAction, sendTestEmailAction } from '@/lib/crm-actions'
import type { EmailTemplate } from '@/lib/email-templates'
import { PLACEHOLDERS } from '@/lib/templates'
import { btn, ErrorText, inputClass, Pill } from './ui'
import { ListSkeleton } from '../Skeleton'

type Draft = Pick<EmailTemplate, 'name' | 'subject' | 'body'>

/**
 * Admin, Settings → Email (desktop and phone): whether email sending is
 * connected (setting names only, never values), a test email, and the
 * company's email templates.
 */
export function EmailSettings() {
  const [setup, setSetup] = useState<EmailSetup | null>(null)
  const [items, setItems] = useState<Draft[]>([])
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [testStatus, setTestStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    void emailSetupAction().then((result) => {
      if (!result.ok) return setError(result.error)
      setSetup(result.data)
      setItems(result.data.templates.map(({ name, subject, body }) => ({ name, subject, body })))
    })
  }, [])

  const update = (index: number, key: keyof Draft, value: string) =>
    setItems((current) => current.map((item, i) => (i === index ? { ...item, [key]: value } : item)))
  const move = (index: number, by: number) =>
    setItems((current) => {
      const next = [...current]
      const [item] = next.splice(index, 1)
      next.splice(Math.max(0, Math.min(next.length, index + by)), 0, item)
      return next
    })

  if (error) return <ErrorText>{error}</ErrorText>
  if (!setup) return <ListSkeleton rows={3} label="Loading email settings" />

  return (
    <div className="ui-scope flex flex-col gap-4">
      <section aria-label="Email sending" className="flex flex-col gap-2 rounded-lg border border-[var(--ui-line)] p-3">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="mr-auto text-sm">Send from the CRM</strong>
          {setup.connected ? <Pill tone="green">Connected</Pill> : <Pill>Not connected</Pill>}
        </div>
        {setup.connected ? (
          <>
            <p className="text-xs !text-[var(--ui-muted)]">
              Emails go out from {setup.from} with the agent’s name as the sender, and clients’ replies go to the agent’s own
              inbox. Every email is logged on the lead’s timeline. Last 7 days: {setup.sentThisWeek} sent.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                className={btn.secondary}
                disabled={testing}
                onClick={async () => {
                  setTesting(true)
                  setTestStatus('')
                  const result = await sendTestEmailAction()
                  setTesting(false)
                  setTestStatus(result.ok ? `Test email sent to ${result.data.to}.` : result.error)
                }}
              >
                {testing ? 'Sending…' : 'Send me a test email'}
              </button>
              {testStatus && (
                <span role="status" className="text-xs font-semibold">
                  {testStatus}
                </span>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-1 text-xs !text-[var(--ui-muted)]">
            <p>
              Until it is connected, the Email button opens the agent’s own email app with the message ready and logs it on the
              lead. To send straight from the CRM, your developer adds your email provider’s SMTP details on the server
              (Google Workspace, Microsoft 365, SendGrid and most others have them):
            </p>
            <p>Set {setup.missing.join(', ')} on the server (see .env.example), then restart the CRM.</p>
          </div>
        )}
      </section>

      <section aria-label="Email templates" className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">Email templates</h3>
        <p className="text-xs !text-[var(--ui-muted)]">
          Placeholders are filled in automatically, in the subject and the message:{' '}
          {PLACEHOLDERS.map(([token, meaning]) => (
            <span key={token} className="mr-2 whitespace-nowrap">
              <code className="rounded bg-black/5 px-1">{token}</code> {meaning}
            </span>
          ))}
        </p>
        {items.map((item, index) => (
          <div key={index} className="flex flex-col gap-2 rounded-lg border border-[var(--ui-line)] p-3">
            <div className="flex items-center gap-2">
              <input
                className={inputClass}
                value={item.name}
                onChange={(e) => update(index, 'name', e.target.value)}
                aria-label="Email template name"
                placeholder="Template name"
              />
              <button className={btn.small} onClick={() => move(index, -1)} aria-label="Move up" disabled={index === 0}>
                ↑
              </button>
              <button
                className={btn.small}
                onClick={() => move(index, 1)}
                aria-label="Move down"
                disabled={index === items.length - 1}
              >
                ↓
              </button>
              <button
                className={btn.small}
                onClick={() => setItems((current) => current.filter((_, i) => i !== index))}
                aria-label={`Remove ${item.name}`}
              >
                Remove
              </button>
            </div>
            <input
              className={inputClass}
              value={item.subject}
              onChange={(e) => update(index, 'subject', e.target.value)}
              aria-label="Email template subject"
              placeholder="Subject"
            />
            <textarea
              className={`${inputClass} min-h-28`}
              value={item.body}
              onChange={(e) => update(index, 'body', e.target.value)}
              aria-label="Email template message"
            />
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <button
            className={btn.secondary}
            onClick={() => setItems((current) => [...current, { name: '', subject: '', body: '' }])}
          >
            + Add template
          </button>
          <button
            className={btn.primary}
            disabled={saving}
            onClick={async () => {
              setSaving(true)
              const result = await saveEmailTemplatesAction(items)
              setSaving(false)
              if (!result.ok) return setStatus(result.error)
              setItems(result.data.map(({ name, subject, body }) => ({ name, subject, body })))
              setStatus('Email templates saved')
            }}
          >
            {saving ? 'Saving…' : 'Save email templates'}
          </button>
          {status && <span className="text-xs font-semibold">{status}</span>}
        </div>
      </section>
    </div>
  )
}
