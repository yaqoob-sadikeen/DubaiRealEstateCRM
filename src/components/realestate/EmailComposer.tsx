'use client'

import { useEffect, useMemo, useState } from 'react'
import type { Lead } from '@/data/mockData'
import { emailComposerAction, saveActivityAction, sendEmailAction } from '@/lib/crm-actions'
import type { LeadActivity, PropertyItem, ViewingItem } from '@/lib/crm-types'
import { formatDateTime } from '@/lib/dubai-time'
import {
  fillEmailTemplate,
  mailtoUrl,
  MAX_SUBJECT_LENGTH,
  type EmailTemplate,
} from '@/lib/email-templates'
import { propertySummary } from '@/lib/matching'
import { formatMoney } from '@/lib/money'
import type { LeadAutomation } from '@/lib/stage-rules'
import { btn, Dialog, ErrorText, inputClass } from './ui'

/**
 * Email a lead from one of the company's templates (Settings → Email). When the
 * server has its email settings it sends from the CRM (the agent's name as the
 * sender, replies to the agent's inbox); otherwise it opens the email app with
 * the message ready. Either way it is logged on the lead's timeline.
 */
export function EmailComposer({
  lead,
  agentName,
  property = null,
  viewing = null,
  onClose,
  onLogged,
}: {
  lead: Lead
  agentName: string
  property?: PropertyItem | null
  viewing?: ViewingItem | null
  onClose: () => void
  onLogged?: (activity: LeadActivity, automation?: LeadAutomation) => void
}) {
  const values = useMemo(
    () => ({
      client: lead.name.split(' ')[0],
      agent: agentName,
      property: property?.title ?? viewing?.propertyTitle ?? '',
      details: property ? propertySummary(property) : '',
      price: property ? formatMoney(property.priceAED) : '',
      date: viewing ? formatDateTime(viewing.scheduledAt) : '',
      location: viewing?.location ?? (property ? `${property.title}, ${property.area}` : ''),
    }),
    [lead.name, agentName, property, viewing],
  )
  const [setup, setSetup] = useState<{ enabled: boolean; templates: EmailTemplate[] } | null>(null)
  const [templateId, setTemplateId] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [log, setLog] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  const choose = (template: EmailTemplate) => {
    const filled = fillEmailTemplate(template, values)
    setTemplateId(template.id)
    setSubject(filled.subject)
    setBody(filled.body)
  }

  useEffect(() => {
    let live = true
    void emailComposerAction().then((result) => {
      if (!live) return
      if (!result.ok) return setError(result.error)
      setSetup(result.data)
      const { templates } = result.data
      // Start with the template that fits what was clicked.
      const preferred =
        (viewing && templates.find((t) => /viewing/i.test(t.name))) ||
        (property && templates.find((t) => /property|listing/i.test(t.name))) ||
        templates[0]
      if (preferred) choose(preferred)
    })
    return () => {
      live = false
    }
    // Load once when the composer opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const to = lead.email.trim()
  const ready = () => {
    if (!subject.trim()) return 'Add a subject.'
    if (!body.trim()) return 'Write a message first.'
    return ''
  }

  const openApp = async () => {
    const problem = ready()
    if (problem) return setError(problem)
    // Open the email app straight from the click, then log.
    window.location.href = mailtoUrl(to, subject.trim(), body.trim())
    if (log) {
      const result = await saveActivityAction(
        lead.id,
        'email',
        `Subject: ${subject.trim()}\n\n${body.trim()}`,
      )
      if (!result.ok) return setError(`Your email app opened, but logging failed: ${result.error}`)
      const { automation, ...activity } = result.data
      onLogged?.(activity, automation)
    }
    onClose()
  }

  const send = async () => {
    const problem = ready()
    if (problem) return setError(problem)
    setSending(true)
    setError('')
    const result = await sendEmailAction(String(lead.id), { subject, body })
    setSending(false)
    if (!result.ok) return setError(result.error)
    onLogged?.(result.data.activity, result.data.automation)
    onClose()
  }

  return (
    <Dialog
      title={`Email ${lead.name}`}
      onClose={onClose}
      footer={
        <>
          {setup && !setup.enabled && (
            <label className="mr-auto flex items-center gap-2 text-xs">
              <input type="checkbox" checked={log} onChange={(e) => setLog(e.target.checked)} /> Log
              on the timeline
            </label>
          )}
          <button className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          {setup?.enabled ? (
            <>
              <button className={btn.secondary} onClick={() => void openApp()}>
                Open email app
              </button>
              <button className={btn.primary} disabled={sending} onClick={() => void send()}>
                {sending ? 'Sending…' : 'Send email'}
              </button>
            </>
          ) : (
            <button className={btn.primary} disabled={!setup} onClick={() => void openApp()}>
              Open email app
            </button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-xs !text-[var(--ui-muted)]">
          To {to}
          {setup?.enabled && ` · from you via the company address; replies come to your inbox`}
        </p>
        {setup && setup.templates.length > 0 && (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Email template">
            {setup.templates.map((template) => (
              <button
                key={template.id}
                role="radio"
                aria-checked={templateId === template.id}
                onClick={() => choose(template)}
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  templateId === template.id
                    ? 'border-[var(--ui-accent)] bg-[var(--ui-accent)] !text-white'
                    : 'border-[var(--ui-line)]'
                }`}
              >
                {template.name}
              </button>
            ))}
          </div>
        )}
        {!setup && !error && <p className="text-xs">Loading templates…</p>}
        {setup && (
          <>
            <input
              aria-label="Subject"
              placeholder="Subject"
              className={inputClass}
              maxLength={MAX_SUBJECT_LENGTH}
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            />
            <textarea
              aria-label="Email message"
              className={`${inputClass} min-h-48`}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
          </>
        )}
        {error && <ErrorText>{error}</ErrorText>}
      </div>
    </Dialog>
  )
}
