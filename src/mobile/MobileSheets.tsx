'use client'

import { useState } from 'react'
import { saveActivityAction } from '@/lib/crm-actions'
import { Icon } from '@/components/Icon'
import { countryByIso, countryByName, countryForNationality, nationalityFlag } from '@/data/countries'
import { CountryPicker } from '@/components/CountryPicker'
import { useCountryPair } from '@/lib/use-country-pair'
import { DueDateTimePicker, dueFromISO, dueToISO, type DueValue, formatDueLabel } from '@/components/DueDateTimePicker'
import { areas, languages, Lead, Role, sources, TeamMember } from '@/data/mockData'
import { ACTIVITY_LABELS, type ActivityKind, type LeadActivity, type LeadProperty } from '@/lib/crm-types'
import { DuplicateNotice, useDuplicateCheck } from '@/components/realestate/DuplicateNotice'
import { addDaysToKey, dubaiDayKey, formatDateTime, isoFromDubai } from '@/lib/dubai-time'
import { CALL_OUTCOMES, callNotes, callOutcome, type CallOutcome, type PendingCall } from '@/lib/call-log'
import { NoteInput } from '@/components/NoteInput'
import { useMentionable } from '@/lib/use-mentionable'
import { type LeadAutomation } from '@/lib/stage-rules'
import { BottomSheet, LOG_TYPES, MobileAgentSelect, sameId, type Sheet } from '@/mobile/parts'

export function QuickActions({ choose }: { choose: (sheet: Sheet, type?: ActivityKind) => void }) {
  const actions: Array<[Sheet, string, string, string, ActivityKind?]> = [
    ['lead', 'Add lead', 'Capture a new enquiry', 'users'],
    ['log', 'Log a call', 'Save call notes and a follow-up', 'phone', 'call'],
    ['log', 'Log WhatsApp', 'Record a WhatsApp conversation', 'message', 'whatsapp'],
    ['log', 'Log a viewing', 'Record a property viewing', 'calendar', 'viewing'],
    ['task', 'Add task', 'Set a reminder', 'check'],
    ['note', 'Add note', 'Save a quick note on a lead', 'edit'],
  ]
  return (
    <div className="m-quick-list">
      {actions.map(([sheet, label, note, icon, type]) => (
        <button onClick={() => choose(sheet, type)} key={label}>
          <span>
            <Icon name={icon} />
          </span>
          <div>
            <strong>{label}</strong>
            <small>{note}</small>
          </div>
          <Icon name="chevron" />
        </button>
      ))}
    </div>
  )
}

/** Searchable lead dropdown for the quick-action sheets. */
export function LeadSelect({
  leads,
  value,
  onChange,
  allowNone = false,
}: {
  leads: Lead[]
  value: string
  onChange: (id: string) => void
  allowNone?: boolean
}) {
  const sorted = [...leads].sort((a, b) => a.name.localeCompare(b.name))
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} aria-label="Lead">
      {allowNone ? <option value="">General (no lead)</option> : <option value="">Choose a lead…</option>}
      {sorted.map((item) => (
        <option value={String(item.id)} key={item.id}>
          {item.name} · {item.phone}
        </option>
      ))}
    </select>
  )
}

export const FOLLOW_UP_CHOICES = ['Tomorrow', 'In 3 days', 'Next week', 'Pick a date', 'No follow-up'] as const
export type FollowUpChoice = (typeof FOLLOW_UP_CHOICES)[number]

/** Next follow-up for a quick choice, at 10:00 Dubai time. */
export const followUpFromChoice = (choice: FollowUpChoice, picked: DueValue) => {
  if (choice === 'No follow-up') return null
  if (choice === 'Pick a date') return picked.date ? dueToISO({ date: picked.date, time: picked.time || '10:00' }) : ''
  const days = choice === 'Tomorrow' ? 1 : choice === 'In 3 days' ? 3 : 7
  return isoFromDubai(addDaysToKey(dubaiDayKey(), days), '10:00')
}

export function LogActivitySheet({
  initialType,
  leads,
  fixedLead,
  online,
  onClose,
  onSaved,
  members = [],
  userId = '',
}: {
  initialType: ActivityKind
  leads: Lead[]
  fixedLead: Lead | null
  online: boolean
  /** Colleagues, for @mentions in the note. */
  members?: TeamMember[]
  userId?: string | number
  onClose: () => void
  onSaved: (activity: LeadActivity, lead: Lead, nextISO: string | null, automation?: LeadAutomation) => void
}) {
  const [type, setType] = useState<ActivityKind>(initialType)
  const [leadId, setLeadId] = useState(fixedLead ? String(fixedLead.id) : '')
  const [note, setNote] = useState('')
  const [followup, setFollowup] = useState<FollowUpChoice>('Tomorrow')
  const [picked, setPicked] = useState<DueValue>({ date: '', time: '10:00' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const lead = fixedLead ?? leads.find((item) => String(item.id) === leadId)
  const people = useMentionable(lead, members, userId)
  return (
    <BottomSheet title={`Log ${ACTIVITY_LABELS[type].toLowerCase()}`} onClose={onClose} full>
      <form
        className="m-call-form"
        onSubmit={async (event) => {
          event.preventDefault()
          if (!lead) return setError('Choose a lead.')
          if (!note.trim()) return setError('Add a short note about what happened.')
          const nextISO = followUpFromChoice(followup, picked)
          if (nextISO === '') return setError('Pick the follow-up date.')
          setSaving(true)
          const result = await saveActivityAction(lead.id, type, note, nextISO)
          setSaving(false)
          if (!result.ok) return setError(result.error)
          const { automation, ...activity } = result.data
          onSaved(activity, lead, nextISO, automation)
        }}
      >
        <div className="m-followup-chips" role="radiogroup" aria-label="Activity type">
          {LOG_TYPES.map((item) => (
            <button
              type="button"
              role="radio"
              aria-checked={type === item}
              className={type === item ? 'active' : ''}
              onClick={() => setType(item)}
              key={item}
            >
              {ACTIVITY_LABELS[item]}
            </button>
          ))}
        </div>
        {!fixedLead && (
          <label>
            Lead
            <LeadSelect leads={leads} value={leadId} onChange={setLeadId} />
          </label>
        )}
        <label>
          Notes <span>Shown in the lead timeline</span>
          <NoteInput aria-label="Notes" value={note} onChange={setNote} placeholder="What happened?" rows={3} autoFocus people={people} />
        </label>
        <fieldset>
          <legend>Next follow-up</legend>
          <div className="m-followup-chips">
            {FOLLOW_UP_CHOICES.map((item) => (
              <button
                type="button"
                className={followup === item ? 'active' : ''}
                onClick={() => setFollowup(item)}
                key={item}
              >
                {item}
              </button>
            ))}
          </div>
          {followup === 'Pick a date' && <DueDateTimePicker value={picked} onChange={setPicked} large />}
        </fieldset>
        {error && <p className="text-sm text-[var(--tone-red-fg)]">{error}</p>}
        <button className="m-primary m-save-call" disabled={!online || saving}>
          {!online ? 'Reconnect to save' : saving ? 'Saving…' : `Save ${ACTIVITY_LABELS[type].toLowerCase()}`}
        </button>
      </form>
    </BottomSheet>
  )
}

/** "How did the call go?" — asked when the agent comes back to the app after a call. */
export function CallOutcomeSheet({
  call,
  lead,
  onClose,
  onSaved,
  members = [],
  userId = '',
}: {
  call: PendingCall
  lead: Lead
  members?: TeamMember[]
  userId?: string | number
  onClose: () => void
  onSaved: (activity: LeadActivity, nextISO: string | null, automation?: LeadAutomation) => void
}) {
  const people = useMentionable(lead, members, userId)
  const [outcome, setOutcome] = useState<CallOutcome | null>(null)
  const [note, setNote] = useState('')
  const [followup, setFollowup] = useState<FollowUpChoice>('Tomorrow')
  const [picked, setPicked] = useState<DueValue>({ date: '', time: '10:00' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const choose = (key: CallOutcome) => {
    setOutcome(key)
    setFollowup(callOutcome(key).followUp)
    setError('')
  }
  return (
    <BottomSheet title="How did the call go?" onClose={onClose} full>
      <form
        className="m-call-form m-call-outcome"
        onSubmit={async (event) => {
          event.preventDefault()
          if (!outcome) return setError('Choose how the call went.')
          const nextISO = followUpFromChoice(followup, picked)
          if (nextISO === '') return setError('Pick the follow-up date.')
          setSaving(true)
          const result = await saveActivityAction(
            lead.id,
            'call',
            callNotes(outcome, note),
            nextISO,
            new Date(call.startedAt).toISOString(),
          )
          setSaving(false)
          if (!result.ok) return setError(result.error)
          const { automation, ...activity } = result.data
          onSaved(activity, nextISO, automation)
        }}
      >
        <p className="m-call-who">
          <strong>{lead.name}</strong>
          <span>
            {lead.phone} · called {formatDateTime(new Date(call.startedAt).toISOString())}
          </span>
        </p>
        <div className="m-outcome-grid" role="radiogroup" aria-label="Call outcome">
          {CALL_OUTCOMES.map((item) => (
            <button
              type="button"
              role="radio"
              aria-checked={outcome === item.key}
              className={outcome === item.key ? 'active' : ''}
              onClick={() => choose(item.key)}
              key={item.key}
            >
              {item.label}
            </button>
          ))}
        </div>
        <label>
          Call notes <span>Optional · shown in the timeline</span>
          <NoteInput
            aria-label="Call notes"
            value={note}
            onChange={setNote}
            placeholder="What did you talk about? Budget, areas, next steps…"
            rows={4}
            people={people}
          />
        </label>
        <fieldset>
          <legend>Next follow-up</legend>
          <div className="m-followup-chips">
            {FOLLOW_UP_CHOICES.map((item) => (
              <button
                type="button"
                className={followup === item ? 'active' : ''}
                onClick={() => setFollowup(item)}
                key={item}
              >
                {item}
              </button>
            ))}
          </div>
          {followup === 'Pick a date' && <DueDateTimePicker value={picked} onChange={setPicked} large />}
        </fieldset>
        {error && <p className="text-sm text-[var(--tone-red-fg)]">{error}</p>}
        <div className="m-call-buttons">
          <button type="button" className="m-secondary" onClick={onClose}>
            Skip
          </button>
          <button className="m-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save call'}
          </button>
        </div>
      </form>
    </BottomSheet>
  )
}

export function FollowUpSheet({
  lead,
  onClose,
  onSave,
}: {
  lead: Lead
  onClose: () => void
  onSave: (iso: string | null) => Promise<void>
}) {
  const [value, setValue] = useState<DueValue>(
    lead.nextFollowUpISO ? dueFromISO(lead.nextFollowUpISO) : { date: addDaysToKey(dubaiDayKey(), 1), time: '10:00' },
  )
  return (
    <BottomSheet title="Next follow-up" onClose={onClose}>
      <div className="m-simple-form">
        <DueDateTimePicker value={value} onChange={setValue} large />
        <button className="m-primary" disabled={!value.date} onClick={() => void onSave(dueToISO(value))}>
          Save {value.date ? `· ${formatDueLabel(value)}` : ''}
        </button>
        {lead.nextFollowUpISO && (
          <button className="m-secondary" onClick={() => void onSave(null)}>
            Clear follow-up
          </button>
        )}
      </div>
    </BottomSheet>
  )
}

export function PropertySheet({
  property,
  onClose,
  onSave,
  onDelete,
}: {
  property: LeadProperty | null
  onClose: () => void
  onSave: (input: { name: string; detail: string; price: string }) => Promise<string | null>
  onDelete?: () => void
}) {
  const [name, setName] = useState(property?.name ?? '')
  const [detail, setDetail] = useState(property?.detail ?? '')
  const [price, setPrice] = useState(property?.price ?? '')
  const [error, setError] = useState('')
  return (
    <BottomSheet title={property ? 'Edit property' : 'Add property'} onClose={onClose} full>
      <form
        className="m-simple-form"
        onSubmit={async (event) => {
          event.preventDefault()
          if (!name.trim()) return setError('Enter the property or project name.')
          const result = await onSave({ name, detail, price })
          if (result) setError(result)
        }}
      >
        <label>
          Property or project
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Creek Beach · Savanna" />
        </label>
        <label>
          Details
          <input value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="e.g. 2 BR · 1,148 sq ft" />
        </label>
        <label>
          Asking price
          <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="e.g. AED 2,480,000" />
        </label>
        {error && <p className="text-sm text-[var(--tone-red-fg)]">{error}</p>}
        <button className="m-primary">{property ? 'Save changes' : 'Add property'}</button>
        {onDelete && (
          <button type="button" className="m-secondary" onClick={onDelete}>
            Remove property
          </button>
        )}
      </form>
    </BottomSheet>
  )
}

export const BEDROOM_OPTIONS = ['Studio', '1 BR', '2 BR', '3 BR', '4 BR', '5+ BR', 'Villa / townhouse', 'Office / retail']

/** Add (quick capture with optional details) or edit a lead. */
export function LeadFormSheet({
  lead,
  role,
  agents,
  currentUserId,
  online,
  onClose,
  onSave,
  onOpenLead,
}: {
  lead: Lead | null
  role: Role
  agents: TeamMember[]
  currentUserId: string | number
  online: boolean
  onClose: () => void
  /** Resolves to an error message, or null when saved. */
  onSave: (lead: Lead) => Promise<string | null>
  /** Opens an existing lead (from the duplicate warning). */
  onOpenLead?: (leadId: string) => void
}) {
  const [more, setMore] = useState(Boolean(lead))
  const [name, setName] = useState(lead?.name ?? '')
  const { phoneIso, legacyCode, countryCode, localNumber, residence, choosePhoneCountry, chooseResidence } =
    useCountryPair({ phone: lead?.phone, residence: lead?.residence })
  const [phone, setPhone] = useState(localNumber)
  const [whatsapp, setWhatsapp] = useState(lead?.whatsapp ?? '')
  const [email, setEmail] = useState(lead?.email ?? '')
  const [nationalityIso, setNationalityIso] = useState(countryForNationality(lead?.nationality)?.iso ?? '')
  const [source, setSource] = useState(lead?.source ?? 'Bayut')
  const [sourceDetail, setSourceDetail] = useState(lead?.sourceDetail ?? '')
  const [purpose, setPurpose] = useState<Lead['purpose']>(lead?.purpose ?? 'Investment')
  const [budget, setBudget] = useState(lead?.budget ? String(lead.budget) : '')
  const [currency, setCurrency] = useState<Lead['currency']>(lead?.currency ?? 'AED')
  const [language, setLanguage] = useState(lead?.language ?? 'English')
  const [financing, setFinancing] = useState(lead?.financing ?? 'Unknown')
  const [area, setArea] = useState(lead && lead.area !== 'Not specified' ? lead.area : '')
  const [bedrooms, setBedrooms] = useState(lead && lead.bedrooms !== 'Not specified' ? lead.bedrooms : '')
  const [goldenVisa, setGoldenVisa] = useState(lead?.goldenVisa ?? false)
  const [agentId, setAgentId] = useState<string | number | null>(
    // Admins own no leads, so they always choose; managers and agents keep it by default.
    role === 'Agent' ? currentUserId : (lead?.agentId ?? (role === 'Admin' ? null : currentUserId)),
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const duplicates = useDuplicateCheck(`${countryCode} ${phone}`, email, lead?.id)
  // Adding a likely duplicate needs a second, deliberate tap.
  const [duplicateConfirmed, setDuplicateConfirmed] = useState(false)
  const languageOptions = languages.includes(language) ? languages : [language, ...languages]
  return (
    <BottomSheet title={lead ? 'Edit lead' : 'Quick lead capture'} onClose={onClose} full>
      <form
        className="m-quick-lead"
        onSubmit={async (event) => {
          event.preventDefault()
          if (!name.trim()) return setError('Enter the client’s name.')
          if (phone.replace(/\D/g, '').length < 5) return setError('Enter a valid phone number.')
          if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Enter a valid email address.')
          if (!lead && duplicates.length > 0 && !duplicateConfirmed) {
            setDuplicateConfirmed(true)
            return setError('This looks like an existing lead. Tap “Add lead” again to add it anyway.')
          }
          const nationality = countryByIso(nationalityIso)?.name ?? lead?.nationality ?? ''
          if (role === 'Admin' && !agentId) return setError('Choose a manager or agent to own this lead.')
          // Nobody chosen: the lead stays with whoever adds it.
          const ownerId = agentId ?? currentUserId
          const agent = agents.find((member) => sameId(member.id, ownerId))
          const base: Lead =
            lead ??
            ({
              id: `new-${crypto.randomUUID()}`,
              stage: 'New',
              nextFollowUp: 'Not scheduled',
              nextFollowUpISO: null,
              lastContacted: 'No activity yet',
              overdue: false,
              budgetMin: null,
            } as Lead)
          setSaving(true)
          const result = await onSave({
            ...base,
            name: name.trim(),
            phone: `${countryCode} ${phone.trim()}`.trim(),
            whatsapp: whatsapp.trim(),
            email: email.trim(),
            nationality,
            flag: nationalityFlag(nationality),
            residence,
            language,
            source,
            sourceDetail,
            purpose,
            budget: budget ? Number(budget) : 0,
            currency,
            financing,
            area,
            bedrooms,
            goldenVisa,
            agent: agent?.name ?? lead?.agent ?? '',
            agentId: ownerId,
          })
          setSaving(false)
          if (result) setError(result)
        }}
      >
        <label>
          Full name
          <input required value={name} onChange={(event) => setName(event.target.value)} placeholder="Client name" />
        </label>
        <label>
          Phone
          <div className="m-phone-field">
            <CountryPicker
              label="Country code"
              display="dial"
              variant="sheet"
              value={phoneIso}
              fallbackLabel={legacyCode}
              onChange={choosePhoneCountry}
            />
            <input
              required
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="Phone number"
            />
          </div>
        </label>
        <div className="m-form-two">
          <label>
            Nationality
            <CountryPicker
              label="Nationality"
              display="name"
              variant="sheet"
              value={nationalityIso}
              fallbackLabel={lead?.nationality && !nationalityIso ? lead.nationality : 'Select'}
              onChange={setNationalityIso}
            />
          </label>
          <label>
            Source
            <select value={source} onChange={(event) => setSource(event.target.value)}>
              {sources.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="m-form-two">
          <label>
            Budget ({currency})
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={budget}
              onChange={(event) => setBudget(event.target.value)}
              placeholder="1500000"
            />
          </label>
          <label>
            Purpose
            <select value={purpose} onChange={(event) => setPurpose(event.target.value as Lead['purpose'])}>
              <option>Investment</option>
              <option>End-use</option>
              <option>Both</option>
            </select>
          </label>
        </div>
        {role !== 'Agent' && (
          <label>
            Assigned to
            <MobileAgentSelect
              label="Assigned to"
              value={agentId}
              agents={agents}
              onChange={(member) => setAgentId(member.id)}
            />
          </label>
        )}
        <button type="button" className="m-more-details" onClick={() => setMore(!more)} aria-expanded={more}>
          {more ? 'Hide extra details' : 'Add more details'} <Icon name="chevron" />
        </button>
        {more && (
          <div className="m-expanded-fields">
            <label>
              Email
              <input
                type="email"
                inputMode="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
              />
            </label>
            <label>
              WhatsApp (if different)
              <input
                type="tel"
                inputMode="tel"
                value={whatsapp}
                onChange={(event) => setWhatsapp(event.target.value)}
                placeholder={`Same as phone (${countryCode})`}
              />
            </label>
            <div className="m-form-two">
              <label>
                Country of residence
                <CountryPicker
                  label="Country of residence"
                  display="name"
                  variant="sheet"
                  value={countryByName(residence)?.iso ?? ''}
                  fallbackLabel={residence}
                  onChange={(iso) => chooseResidence(countryByIso(iso)!.name)}
                />
              </label>
              <label>
                Preferred language
                <select value={language} onChange={(event) => setLanguage(event.target.value)}>
                  {languageOptions.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="m-form-two">
              <label>
                Financing
                <select value={financing} onChange={(event) => setFinancing(event.target.value)}>
                  <option>Cash</option>
                  <option>Mortgage</option>
                  <option>Unknown</option>
                </select>
              </label>
              <label>
                Currency
                <select value={currency} onChange={(event) => setCurrency(event.target.value as Lead['currency'])}>
                  {['AED', 'USD', 'GBP', 'EUR', 'INR', 'LKR'].map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="m-form-two">
              <label>
                Preferred area
                <select value={area} onChange={(event) => setArea(event.target.value)}>
                  <option value="">Any</option>
                  {[...new Set([...(area && !areas.includes(area) ? [area] : []), ...areas])].map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label>
                Bedrooms
                <select value={bedrooms} onChange={(event) => setBedrooms(event.target.value)}>
                  <option value="">Any</option>
                  {[...new Set([...(bedrooms && !BEDROOM_OPTIONS.includes(bedrooms) ? [bedrooms] : []), ...BEDROOM_OPTIONS])].map(
                    (item) => (
                      <option key={item}>{item}</option>
                    ),
                  )}
                </select>
              </label>
            </div>
            <label>
              Campaign or listing reference
              <input
                value={sourceDetail}
                onChange={(event) => setSourceDetail(event.target.value)}
                placeholder="Optional"
              />
            </label>
            <label className="m-check-row">
              <input type="checkbox" checked={goldenVisa} onChange={(event) => setGoldenVisa(event.target.checked)} />{' '}
              Interested in Golden Visa
            </label>
          </div>
        )}
        {duplicates.length > 0 && (
          <DuplicateNotice
            matches={duplicates}
            onOpen={
              onOpenLead
                ? (id) => {
                    onClose()
                    onOpenLead(id)
                  }
                : undefined
            }
          />
        )}
        {error && <p className="text-sm text-[var(--tone-red-fg)]">{error}</p>}
        <button className="m-primary m-save-call" disabled={!online || saving}>
          {!online ? 'Reconnect to save' : saving ? 'Saving…' : lead ? 'Save changes' : 'Add lead'}
        </button>
      </form>
    </BottomSheet>
  )
}
