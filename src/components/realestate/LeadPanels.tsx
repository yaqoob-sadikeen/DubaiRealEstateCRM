'use client'

import { downloadIcs, googleCalendarUrl } from '@/lib/calendar'
import { useState } from 'react'
import { DueDateTimePicker, dueToISO, type DueValue } from '@/components/DueDateTimePicker'
import type { Lead } from '@/data/mockData'
import { saveLeadPropertyAction, scheduleViewingAction, updateViewingAction } from '@/lib/crm-actions'
import {
  VIEWING_STATUS_LABELS,
  type LeadProperty,
  type PropertyItem,
  type TemplateItem,
  type ViewingItem,
  type ViewingStatus,
} from '@/lib/crm-types'
import { addDaysToKey, dubaiDayKey, formatDateTime, isPast } from '@/lib/dubai-time'
import { matchPropertiesForLead, propertySummary } from '@/lib/matching'
import { formatMoney } from '@/lib/money'
import { withAutomation, withStageNotice } from '@/lib/stage-rules'
import { btn, ErrorText, inputClass, Pill } from './ui'
import { WhatsAppComposer } from './WhatsAppComposer'

/** Best-fitting available properties for a lead, with one-tap actions. */
export function MatchingProperties({
  lead,
  properties,
  templates,
  userName,
  onAdded,
  notify,
}: {
  lead: Lead
  properties: PropertyItem[]
  templates: TemplateItem[]
  userName: string
  onAdded: (property: LeadProperty) => void
  notify: (message: string) => void
}) {
  const matches = matchPropertiesForLead(lead, properties)
  const [sending, setSending] = useState<PropertyItem | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  return (
    <div className="ui-scope flex flex-col gap-2">
      {matches.length === 0 && (
        <p className="text-xs !text-[var(--ui-muted)]">
          {properties.length === 0
            ? 'Add properties to the inventory to see matches here.'
            : 'No available property fits this lead’s budget, bedrooms and type yet.'}
        </p>
      )}
      {matches.map(({ item: property, reasons }) => (
        <div key={property.id} className="flex flex-col gap-1.5 rounded-lg border border-[var(--ui-line)] p-3">
          <div className="flex items-start justify-between gap-2">
            <strong className="text-sm">{property.title}</strong>
            <span className="text-sm font-bold">{formatMoney(property.priceAED)}</span>
          </div>
          <small className="!text-[var(--ui-muted)]">
            {property.area} · {propertySummary(property)}
          </small>
          <div className="flex flex-wrap items-center gap-1.5">
            {reasons.map((reason) => (
              <Pill key={reason} tone="green">
                {reason}
              </Pill>
            ))}
            <span className="ml-auto flex gap-1.5">
              <button
                className={btn.small}
                disabled={busy === property.id}
                onClick={async () => {
                  setBusy(property.id)
                  const result = await saveLeadPropertyAction(lead.id, {
                    name: property.title,
                    detail: `${property.area} · ${propertySummary(property)}`,
                    price: formatMoney(property.priceAED),
                    propertyId: property.id,
                  })
                  setBusy(null)
                  if (!result.ok) return notify(result.error)
                  onAdded(result.data)
                  notify(`${property.title} added to interested properties`)
                }}
              >
                + Interested
              </button>
              <button className={btn.small} onClick={() => setSending(property)}>
                WhatsApp
              </button>
            </span>
          </div>
        </div>
      ))}
      {sending && (
        <WhatsAppComposer
          lead={lead}
          templates={templates}
          agentName={userName}
          property={sending}
          onClose={() => setSending(null)}
        />
      )}
    </div>
  )
}

/** A viewing as a calendar event (client first name only, to keep details private). */
const calendarEvent = (viewing: ViewingItem, lead: Lead) => ({
  uid: viewing.id,
  title: `Viewing: ${viewing.propertyTitle || viewing.location} (${lead.name.split(' ')[0]})`,
  start: new Date(viewing.scheduledAt),
  durationMinutes: 60,
  location: viewing.location,
  details: 'Property viewing from Svish Realty CRM.',
})

const STATUS_TONE: Record<ViewingStatus, 'blue' | 'green' | 'neutral' | 'red'> = {
  scheduled: 'blue',
  completed: 'green',
  cancelled: 'neutral',
  'no-show': 'red',
}

/** A lead's viewings: schedule, confirm on WhatsApp, record the result. */
export function ViewingsPanel({
  lead,
  viewings,
  setViewings,
  properties,
  templates,
  userName,
  onLeadChanged,
  notify,
}: {
  lead: Lead
  viewings: ViewingItem[]
  setViewings: React.Dispatch<React.SetStateAction<ViewingItem[]>>
  properties: PropertyItem[]
  templates: TemplateItem[]
  userName: string
  onLeadChanged: (lead: Lead) => void
  notify: (message: string) => void
}) {
  const mine = viewings
    .filter((viewing) => String(viewing.leadId) === String(lead.id))
    .sort((a, b) => {
      const upcomingA = a.status === 'scheduled' ? 0 : 1
      const upcomingB = b.status === 'scheduled' ? 0 : 1
      return upcomingA - upcomingB || (upcomingA ? b.scheduledAt.localeCompare(a.scheduledAt) : a.scheduledAt.localeCompare(b.scheduledAt))
    })
  const [open, setOpen] = useState(false)
  const [propertyId, setPropertyId] = useState('')
  const [location, setLocation] = useState('')
  const [when, setWhen] = useState<DueValue>({ date: addDaysToKey(dubaiDayKey(), 1), time: '11:00' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState<ViewingItem | null>(null)
  const [finishing, setFinishing] = useState<ViewingItem | null>(null)
  const [outcome, setOutcome] = useState('')
  const [offer, setOffer] = useState(false)

  const matching = matchPropertiesForLead(lead, properties, 10).map((match) => match.item)
  const others = properties.filter((p) => p.status === 'available' && !matching.some((m) => m.id === p.id))

  const schedule = async () => {
    if (!when.date) return setError('Choose the date and time.')
    if (!propertyId && !location.trim()) return setError('Choose a property or enter the location.')
    setSaving(true)
    const scheduledAt = dueToISO({ date: when.date, time: when.time || '11:00' })
    const result = await scheduleViewingAction({ leadId: lead.id, propertyId: propertyId || null, location, scheduledAt })
    setSaving(false)
    if (!result.ok) return setError(result.error)
    const property = properties.find((p) => p.id === propertyId)
    const viewing: ViewingItem = {
      ...result.data.viewing,
      leadName: result.data.viewing.leadName || lead.name,
      propertyTitle: result.data.viewing.propertyTitle || property?.title || '',
      location: result.data.viewing.location || location || (property ? `${property.title}, ${property.area}` : ''),
    }
    setViewings((items) => [...items, viewing])
    // The server says whether the lead moved to Viewing (that rule can be off).
    if (result.data.lead) onLeadChanged(result.data.lead)
    setOpen(false)
    setError('')
    setLocation('')
    setPropertyId('')
    notify(`Viewing scheduled for ${formatDateTime(scheduledAt)}`)
    setConfirming(viewing)
  }

  const update = async (viewing: ViewingItem, status: ViewingStatus, text = '', makingOffer = false) => {
    const result = await updateViewingAction(viewing.id, { status, outcome: text, offer: makingOffer })
    if (!result.ok) return notify(result.error)
    const { automation, ...changes } = result.data
    setViewings((items) => items.map((item) => (item.id === viewing.id ? { ...item, ...changes } : item)))
    if (automation?.stage || automation?.missedCalls !== undefined) onLeadChanged(withAutomation(lead, automation))
    notify(withStageNotice(`Viewing marked ${VIEWING_STATUS_LABELS[status].toLowerCase()}`, automation))
  }

  return (
    <div className="ui-scope flex flex-col gap-3">
      {!open ? (
        <button className={`${btn.primary} self-start`} onClick={() => setOpen(true)}>
          + Schedule viewing
        </button>
      ) : (
        <div className="flex flex-col gap-2 rounded-lg border border-[var(--ui-line)] p-3">
          <select
            className={inputClass}
            value={propertyId}
            onChange={(e) => setPropertyId(e.target.value)}
            aria-label="Property"
          >
            <option value="">Other location (type below)</option>
            {matching.length > 0 && (
              <optgroup label="Matching this lead">
                {matching.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.title} · {p.area} · {formatMoney(p.priceAED)}
                  </option>
                ))}
              </optgroup>
            )}
            {others.length > 0 && (
              <optgroup label="All available">
                {others.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.title} · {p.area}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {!propertyId && (
            <input
              className={inputClass}
              placeholder="Location, e.g. Emaar sales centre, Downtown"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              aria-label="Location"
            />
          )}
          <DueDateTimePicker value={when} onChange={setWhen} />
          {error && <ErrorText>{error}</ErrorText>}
          <div className="flex gap-2">
            <button className={btn.primary} disabled={saving} onClick={() => void schedule()}>
              {saving ? 'Saving…' : 'Schedule'}
            </button>
            <button className={btn.secondary} onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {mine.length === 0 && !open && <p className="text-xs !text-[var(--ui-muted)]">No viewings yet.</p>}
      <ul className="flex flex-col gap-2">
        {mine.map((viewing) => (
          <li key={viewing.id} className="flex flex-col gap-1.5 rounded-lg border border-[var(--ui-line)] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-sm">{formatDateTime(viewing.scheduledAt)}</strong>
              <Pill tone={STATUS_TONE[viewing.status]}>{VIEWING_STATUS_LABELS[viewing.status]}</Pill>
              {viewing.status === 'scheduled' && isPast(viewing.scheduledAt) && <Pill tone="amber">Result needed</Pill>}
            </div>
            <span className="text-xs !text-[var(--ui-muted)]">
              {viewing.propertyTitle || viewing.location}
              {viewing.agentName ? ` · ${viewing.agentName}` : ''}
            </span>
            {viewing.outcome && <p className="text-xs">“{viewing.outcome}”</p>}
            {viewing.status === 'scheduled' && (
              <div className="flex flex-wrap gap-1.5">
                <button className={btn.small} onClick={() => setConfirming(viewing)}>
                  Confirm on WhatsApp
                </button>
                <a
                  className={btn.small}
                  href={googleCalendarUrl(calendarEvent(viewing, lead))}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Google Calendar
                </a>
                <button className={btn.small} onClick={() => downloadIcs(calendarEvent(viewing, lead), 'viewing.ics')}>
                  Outlook / Apple (.ics)
                </button>
                <button
                  className={btn.small}
                  onClick={() => {
                    setFinishing(viewing)
                    setOutcome('')
                    setOffer(false)
                  }}
                >
                  Completed
                </button>
                <button className={btn.small} onClick={() => void update(viewing, 'no-show')}>
                  No-show
                </button>
                <button className={btn.small} onClick={() => void update(viewing, 'cancelled')}>
                  Cancel
                </button>
              </div>
            )}
            {finishing?.id === viewing.id && (
              <div className="flex flex-col gap-2">
                <textarea
                  className={`${inputClass} min-h-16`}
                  placeholder="Client feedback, e.g. liked the layout, wants a higher floor"
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value)}
                  aria-label="Viewing feedback"
                />
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={offer} onChange={(e) => setOffer(e.target.checked)} />
                  Client is making an offer
                </label>
                <div className="flex gap-2">
                  <button
                    className={btn.primary}
                    onClick={async () => {
                      await update(viewing, 'completed', outcome, offer)
                      setFinishing(null)
                    }}
                  >
                    Save result
                  </button>
                  <button className={btn.secondary} onClick={() => setFinishing(null)}>
                    Back
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {confirming && (
        <WhatsAppComposer
          lead={lead}
          templates={templates}
          agentName={userName}
          viewing={confirming}
          property={properties.find((p) => p.id === confirming.propertyId) ?? null}
          onClose={() => setConfirming(null)}
        />
      )}
    </div>
  )
}
