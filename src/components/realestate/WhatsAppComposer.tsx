'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Lead } from '@/data/mockData'
import { loadWhatsAppThreadAction, saveActivityAction, sendWhatsAppAction } from '@/lib/crm-actions'
import type { LeadActivity, PropertyItem, TemplateItem, ViewingItem } from '@/lib/crm-types'
import { formatDateTime } from '@/lib/dubai-time'
import { propertySummary } from '@/lib/matching'
import { formatMoney } from '@/lib/money'
import { fillTemplate, whatsappUrl } from '@/lib/templates'
import type { LeadAutomation } from '@/lib/stage-rules'
import { STATUS_LABELS, type WhatsAppThread } from '@/lib/whatsapp-format'
import { btn, Dialog, ErrorText, inputClass } from './ui'

/** How often an open conversation checks for replies. */
const REFRESH_MS = 15_000

/**
 * Pick a template and adjust the text, then either send it from the CRM (when
 * the company's WhatsApp Business number is connected; replies come back to
 * the lead) or open WhatsApp with it prefilled and log it on the timeline.
 */
export function WhatsAppComposer({
  lead,
  templates,
  agentName,
  property = null,
  viewing = null,
  onClose,
  onLogged,
}: {
  lead: Lead
  templates: TemplateItem[]
  agentName: string
  property?: PropertyItem | null
  viewing?: ViewingItem | null
  onClose: () => void
  /** After a message is logged or sent; `automation` says if the lead moved stage. */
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
  // Start with the template that fits what was clicked.
  const preferred =
    (viewing && templates.find((t) => /viewing/i.test(t.name))) ||
    (property && templates.find((t) => /property|listing/i.test(t.name))) ||
    templates[0]
  const [templateId, setTemplateId] = useState(preferred?.id ?? '')
  const [message, setMessage] = useState(preferred ? fillTemplate(preferred.body, values) : '')
  const [log, setLog] = useState(true)
  const [error, setError] = useState('')
  const [thread, setThread] = useState<WhatsAppThread | null>(null)
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState('')
  const listRef = useRef<HTMLOListElement>(null)
  const number = lead.whatsapp || lead.phone
  const leadId = String(lead.id)

  const refresh = useCallback(async () => {
    const result = await loadWhatsAppThreadAction(leadId)
    if (result.ok) setThread(result.data)
  }, [leadId])

  useEffect(() => {
    void refresh()
  }, [refresh])
  // While the conversation is open, look for replies now and then.
  useEffect(() => {
    if (!thread?.enabled) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [thread?.enabled, refresh])
  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [thread?.messages.length])

  const choose = (template: TemplateItem) => {
    setTemplateId(template.id)
    setMessage(fillTemplate(template.body, values))
  }
  const open = async () => {
    if (!message.trim()) return setError('Write a message first.')
    // Open WhatsApp straight from the tap (pop-up blockers allow it), then log.
    window.open(whatsappUrl(number, message), '_blank', 'noopener,noreferrer')
    if (log) {
      const template = templates.find((t) => t.id === templateId)
      const result = await saveActivityAction(lead.id, 'whatsapp', `${template ? `${template.name}: ` : ''}${message}`)
      if (!result.ok) return setError(`WhatsApp opened, but logging failed: ${result.error}`)
      const { automation, ...activity } = result.data
      onLogged?.(activity, automation)
    }
    onClose()
  }
  const send = async () => {
    if (thread?.windowOpen && !message.trim()) return setError('Write a message first.')
    setSending(true)
    setError('')
    setNotice('')
    const result = await sendWhatsAppAction(leadId, message)
    setSending(false)
    if (!result.ok) return setError(result.error)
    setThread(result.data.thread)
    onLogged?.(result.data.activity, result.data.automation)
    setNotice(thread?.windowOpen ? 'Sent. Replies will appear here and on the timeline.' : 'Opening message sent. When they reply you can write freely.')
    if (thread?.windowOpen) setMessage('')
  }

  const canSend = Boolean(thread?.enabled && (thread.windowOpen || thread.openingTemplate))
  const firstName = lead.name.split(' ')[0]

  return (
    <Dialog
      title={`WhatsApp ${lead.name}`}
      onClose={onClose}
      footer={
        <>
          {!thread?.enabled && (
            <label className="mr-auto flex items-center gap-2 text-xs">
              <input type="checkbox" checked={log} onChange={(e) => setLog(e.target.checked)} /> Log on the timeline
            </label>
          )}
          <button className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          {thread?.enabled ? (
            <>
              <button className={btn.secondary} onClick={() => void open()}>
                Open WhatsApp
              </button>
              <button className={btn.primary} disabled={!canSend || sending} onClick={() => void send()}>
                {sending ? 'Sending…' : thread.windowOpen ? 'Send from CRM' : 'Send opening message'}
              </button>
            </>
          ) : (
            <button className={btn.primary} onClick={() => void open()}>
              Open WhatsApp
            </button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-xs !text-[var(--ui-muted)]">To {number}</p>
        {thread?.enabled && (
          <section aria-label="WhatsApp conversation" className="flex flex-col gap-2">
            {thread.messages.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--ui-line)] px-3 py-3 text-center text-xs !text-[var(--ui-muted)]">
                No WhatsApp messages from the CRM yet. Replies to messages you send here appear in this conversation.
              </p>
            ) : (
              <ol ref={listRef} className="flex max-h-56 flex-col gap-1.5 overflow-y-auto rounded-lg bg-[var(--ui-soft)] p-2">
                {thread.messages.map((item) => (
                  <li
                    key={item.id}
                    className={`max-w-[85%] rounded-xl px-3 py-1.5 text-sm shadow-sm ${
                      item.direction === 'out'
                        ? 'self-end bg-[var(--tone-green-bg)] !text-[var(--tone-green-fg)]'
                        : 'self-start bg-[var(--ui-surface)]'
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words">{item.body}</p>
                    <small className="mt-0.5 block text-[length:calc(10px*var(--text-scale))] opacity-80">
                      {formatDateTime(item.at)}
                      {item.direction === 'out' && ` · ${item.author ? `${item.author} · ` : ''}${STATUS_LABELS[item.status]}`}
                      {item.error && ` · ${item.error}`}
                    </small>
                  </li>
                ))}
              </ol>
            )}
            {!thread.windowOpen && (
              <p className="rounded-lg bg-[var(--tone-amber-bg)] px-3 py-2 text-xs !text-[var(--tone-amber-fg)]">
                {thread.openingTemplate
                  ? `${firstName} hasn’t written in the last 24 hours, so WhatsApp only allows your approved opening message (“${thread.openingTemplate}”) until they reply. The text below is used only by “Open WhatsApp”.`
                  : `${firstName} hasn’t written in the last 24 hours, so WhatsApp only allows an approved template. Use “Open WhatsApp” for now.`}
              </p>
            )}
          </section>
        )}
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Template">
          {templates.map((template) => (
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
        <textarea
          aria-label="Message"
          className={`${inputClass} min-h-32`}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
        {notice && (
          <p role="status" className="text-xs font-semibold !text-[var(--tone-green-fg)]">
            {notice}
          </p>
        )}
        {error && <ErrorText>{error}</ErrorText>}
      </div>
    </Dialog>
  )
}
