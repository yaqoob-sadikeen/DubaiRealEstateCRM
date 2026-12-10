'use client'

import { useMemo, useState } from 'react'
import type { Lead } from '@/data/mockData'
import { saveActivityAction } from '@/lib/crm-actions'
import type { LeadActivity, PropertyItem, TemplateItem, ViewingItem } from '@/lib/crm-types'
import { formatDateTime } from '@/lib/dubai-time'
import { propertySummary } from '@/lib/matching'
import { formatMoney } from '@/lib/money'
import { fillTemplate, whatsappUrl } from '@/lib/templates'
import { btn, Dialog, ErrorText, inputClass } from './ui'

/**
 * Pick a template, adjust the text, open WhatsApp with it prefilled, and log
 * the message on the lead's timeline.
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
  onLogged?: (activity: LeadActivity) => void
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
  const number = lead.whatsapp || lead.phone

  const choose = (template: TemplateItem) => {
    setTemplateId(template.id)
    setMessage(fillTemplate(template.body, values))
  }
  const send = async () => {
    if (!message.trim()) return setError('Write a message first.')
    // Open WhatsApp straight from the tap (pop-up blockers allow it), then log.
    window.open(whatsappUrl(number, message), '_blank', 'noopener,noreferrer')
    if (log) {
      const template = templates.find((t) => t.id === templateId)
      const result = await saveActivityAction(lead.id, 'whatsapp', `${template ? `${template.name}: ` : ''}${message}`)
      if (!result.ok) return setError(`WhatsApp opened, but logging failed: ${result.error}`)
      onLogged?.(result.data)
    }
    onClose()
  }

  return (
    <Dialog
      title={`WhatsApp ${lead.name}`}
      onClose={onClose}
      footer={
        <>
          <label className="mr-auto flex items-center gap-2 text-xs">
            <input type="checkbox" checked={log} onChange={(e) => setLog(e.target.checked)} /> Log on the timeline
          </label>
          <button className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button className={btn.primary} onClick={() => void send()}>
            Open WhatsApp
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-xs !text-[var(--ui-muted)]">To {number}</p>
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
          className={`${inputClass} min-h-40`}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
        {error && <ErrorText>{error}</ErrorText>}
      </div>
    </Dialog>
  )
}
