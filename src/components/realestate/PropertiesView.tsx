'use client'

import { useEffect, useMemo, useState } from 'react'
import { areas, type Lead, type Role } from '@/data/mockData'
import {
  deletePropertyAction,
  deletePropertyPhotoAction,
  saveActivityAction,
  savePropertyAction,
  setCoverPhotoAction,
  uploadPropertyPhotoAction,
} from '@/lib/crm-actions'
import {
  PROPERTY_MARKET_LABELS,
  PROPERTY_STATUS_LABELS,
  PROPERTY_TYPE_LABELS,
  type PropertyItem,
  type PropertyPhoto,
  type PropertyMarket,
  type PropertyStatus,
  type PropertyType,
  type TemplateItem,
} from '@/lib/crm-types'
import { matchLeadsForProperty, propertySummary } from '@/lib/matching'
import { formatMoney } from '@/lib/money'
import { listingReference, PORTAL_LABELS } from '@/lib/portal-feed'
import { MAX_SHARED_PHOTOS, propertyShareText, shareActivityText, sharedPhotoName } from '@/lib/property-share'
import { brochureFileName } from '@/lib/brochure'
import { btn, Dialog, ErrorText, Field, inputClass, Pill } from './ui'
import { CalculatorIcon, MortgageCalculator } from './MortgageCalculator'
import { WhatsAppComposer } from './WhatsAppComposer'
import { confirmAction } from '@/components/confirm'

const STATUS_TONE: Record<PropertyStatus, 'green' | 'amber' | 'red' | 'neutral'> = {
  available: 'green',
  reserved: 'amber',
  sold: 'red',
  'off-market': 'neutral',
}

const canEdit = (property: PropertyItem, role: Role, userId: string | number) =>
  role !== 'Agent' || String(property.createdById) === String(userId)

/** The property inventory: search, filter, add/edit, and leads that match each property. */
export function PropertiesView({
  properties,
  setProperties,
  leads,
  role,
  userId,
  userName,
  userEmail = '',
  templates,
  onOpenLead,
  notify,
}: {
  properties: PropertyItem[]
  setProperties: React.Dispatch<React.SetStateAction<PropertyItem[]>>
  leads: Lead[]
  role: Role
  userId: string | number
  userName: string
  /** Shown on brochures, so clients can reply. */
  userEmail?: string
  templates: TemplateItem[]
  onOpenLead: (leadId: string | number) => void
  notify: (message: string) => void
}) {
  const [query, setQuery] = useState('')
  const [area, setArea] = useState('')
  const [type, setType] = useState('')
  const [beds, setBeds] = useState('')
  const [maxPrice, setMaxPrice] = useState('')
  const [status, setStatus] = useState<'available' | ''>('available')
  const [editing, setEditing] = useState<PropertyItem | 'new' | null>(null)
  const [viewing, setViewing] = useState<PropertyItem | null>(null)

  const areaOptions = useMemo(() => [...new Set([...areas, ...properties.map((p) => p.area)])].sort(), [properties])
  const text = query.trim().toLowerCase()
  const shown = properties.filter(
    (p) =>
      (!text || `${p.title} ${p.project} ${p.developer} ${p.permitNumber}`.toLowerCase().includes(text)) &&
      (!area || p.area === area) &&
      (!type || p.propertyType === type) &&
      (!beds || (beds === '4+' ? p.bedrooms >= 4 : p.bedrooms === Number(beds))) &&
      (!maxPrice || p.priceAED <= Number(maxPrice)) &&
      (!status || p.status === status),
  )

  return (
    <div className="ui-scope flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm !text-[var(--ui-muted)]">
          {shown.length} of {properties.length} properties
        </p>
        <button className={btn.primary} onClick={() => setEditing('new')}>
          + Add property
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
        <input
          className={`${inputClass} col-span-2`}
          placeholder="Search title, project, developer, permit…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search properties"
        />
        <select className={inputClass} value={area} onChange={(e) => setArea(e.target.value)} aria-label="Area">
          <option value="">All areas</option>
          {areaOptions.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <select className={inputClass} value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
          <option value="">All types</option>
          {Object.entries(PROPERTY_TYPE_LABELS).map(([value, label]) => (
            <option value={value} key={value}>
              {label}
            </option>
          ))}
        </select>
        <select className={inputClass} value={beds} onChange={(e) => setBeds(e.target.value)} aria-label="Bedrooms">
          <option value="">Any beds</option>
          <option value="0">Studio</option>
          <option value="1">1 BR</option>
          <option value="2">2 BR</option>
          <option value="3">3 BR</option>
          <option value="4+">4+ BR</option>
        </select>
        <select
          className={inputClass}
          value={status}
          onChange={(e) => setStatus(e.target.value as 'available' | '')}
          aria-label="Status"
        >
          <option value="available">Available only</option>
          <option value="">All statuses</option>
        </select>
        <input
          className={`${inputClass} col-span-2 md:col-span-1`}
          type="number"
          inputMode="numeric"
          min={0}
          placeholder="Max price (AED)"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          aria-label="Maximum price"
        />
      </div>
      {shown.length === 0 && (
        <p className="py-10 text-center text-sm !text-[var(--ui-muted)]">
          {properties.length === 0 ? 'No properties yet. Add your first listing or project.' : 'No properties match.'}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((property) => {
          const matches = matchLeadsForProperty(property, leads).length
          return (
            <button
              key={property.id}
              onClick={() => setViewing(property)}
              className="flex flex-col gap-1.5 overflow-hidden rounded-xl border border-[var(--ui-line)] bg-[var(--ui-surface)] p-4 text-left shadow-sm"
            >
              {property.photos[0] && (
                // eslint-disable-next-line @next/next/no-img-element -- private, permission-checked image
                <img
                  src={property.photos[0].url}
                  alt=""
                  loading="lazy"
                  className="-mx-4 -mt-4 mb-1 aspect-[16/9] w-[calc(100%+2rem)] max-w-none object-cover"
                />
              )}
              <div className="flex items-start justify-between gap-2">
                <strong className="text-sm !text-[var(--ui-accent-text)]">{property.title}</strong>
                <Pill tone={STATUS_TONE[property.status]}>{PROPERTY_STATUS_LABELS[property.status]}</Pill>
              </div>
              <span className="text-xs !text-[var(--ui-muted)]">
                {property.area} · {propertySummary(property)}
              </span>
              <span className="text-base font-bold">{formatMoney(property.priceAED)}</span>
              <span className="flex flex-wrap gap-1.5">
                <Pill>{PROPERTY_MARKET_LABELS[property.market]}</Pill>
                {property.handover && <Pill>Handover {property.handover}</Pill>}
                {matches > 0 && <Pill tone="blue">{matches} matching lead{matches === 1 ? '' : 's'}</Pill>}
                <PortalPills property={property} />
              </span>
            </button>
          )
        })}
      </div>
      {viewing && (
        <PropertyDetail
          property={viewing}
          leads={leads}
          templates={templates}
          userName={userName}
          userEmail={userEmail}
          editable={canEdit(viewing, role, userId)}
          onEdit={() => {
            setEditing(viewing)
            setViewing(null)
          }}
          onOpenLead={(id) => {
            setViewing(null)
            onOpenLead(id)
          }}
          onClose={() => setViewing(null)}
          onPhotosChanged={(photos) => {
            setProperties((items) => items.map((item) => (item.id === viewing.id ? { ...item, photos } : item)))
            setViewing((current) => (current ? { ...current, photos } : current))
          }}
          notify={notify}
        />
      )}
      {editing && (
        <PropertyForm
          property={editing === 'new' ? null : editing}
          canDelete={role !== 'Agent'}
          canPublish={role !== 'Agent'}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setProperties((items) =>
              items.some((item) => item.id === saved.id)
                ? items.map((item) => (item.id === saved.id ? saved : item))
                : [saved, ...items],
            )
            setEditing(null)
            notify(`${saved.title} saved`)
          }}
          onDeleted={(id) => {
            setProperties((items) => items.filter((item) => item.id !== id))
            setEditing(null)
            notify('Property deleted')
          }}
        />
      )}
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  if (!value) return null
  return (
    <div>
      <dt className="text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">{label}</dt>
      <dd className="text-sm font-semibold">{value}</dd>
    </div>
  )
}

function PropertyDetail({
  property,
  leads,
  templates,
  userName,
  userEmail,
  editable,
  onEdit,
  onOpenLead,
  onClose,
  onPhotosChanged,
  notify,
}: {
  property: PropertyItem
  leads: Lead[]
  templates: TemplateItem[]
  userName: string
  userEmail: string
  editable: boolean
  onEdit: () => void
  onOpenLead: (leadId: string | number) => void
  onClose: () => void
  onPhotosChanged: (photos: PropertyPhoto[]) => void
  notify: (message: string) => void
}) {
  const matches = matchLeadsForProperty(property, leads)
  const [whatsappLead, setWhatsappLead] = useState<Lead | null>(null)
  const [sharing, setSharing] = useState(false)
  const [brochure, setBrochure] = useState(false)
  const [calculator, setCalculator] = useState(false)
  return (
    <>
      <Dialog
        title={property.title}
        onClose={onClose}
        wide
        footer={
          <>
            <button className={btn.secondary} onClick={() => setSharing(true)}>
              <ShareIcon /> Share
            </button>
            <button className={btn.secondary} onClick={() => setBrochure(true)}>
              <PdfIcon /> Brochure
            </button>
            <button className={`${btn.secondary} mr-auto`} onClick={() => setCalculator(true)}>
              <CalculatorIcon /> Calculator
            </button>
            <button className={btn.secondary} onClick={onClose}>
              Close
            </button>
            {editable && (
              <button className={btn.primary} onClick={onEdit}>
                Edit property
              </button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <PhotoGallery property={property} editable={editable} onChanged={onPhotosChanged} notify={notify} />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xl font-bold">{formatMoney(property.priceAED)}</span>
            <Pill tone={STATUS_TONE[property.status]}>{PROPERTY_STATUS_LABELS[property.status]}</Pill>
            <Pill>{PROPERTY_MARKET_LABELS[property.market]}</Pill>
            <PortalPills property={property} />
          </div>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Fact label="Area" value={property.area} />
            <Fact label="Type" value={PROPERTY_TYPE_LABELS[property.propertyType]} />
            <Fact label="Bedrooms" value={property.bedrooms === 0 ? 'Studio' : String(property.bedrooms)} />
            <Fact label="Bathrooms" value={property.bathrooms ? String(property.bathrooms) : ''} />
            <Fact label="Size" value={property.sizeSqft ? `${property.sizeSqft.toLocaleString('en-US')} sq ft` : ''} />
            <Fact label="Developer" value={property.developer} />
            <Fact label="Project" value={property.project} />
            <Fact label="Handover" value={property.handover} />
            <Fact label="Payment plan" value={property.paymentPlan} />
            <Fact label="Permit no." value={property.permitNumber} />
            <Fact
              label="Portal reference"
              value={property.publishPropertyFinder || property.publishBayut ? listingReference(property.id) : ''}
            />
            <Fact label="Added by" value={property.createdBy} />
          </dl>
          {property.description && <p className="whitespace-pre-wrap text-sm">{property.description}</p>}
          <section>
            <h3 className="mb-2 text-sm font-semibold !text-[var(--ui-accent-text)]">
              Matching leads ({matches.length})
            </h3>
            {property.status !== 'available' && (
              <p className="text-xs !text-[var(--ui-muted)]">Only available properties are matched to leads.</p>
            )}
            {property.status === 'available' && matches.length === 0 && (
              <p className="text-xs !text-[var(--ui-muted)]">No open leads fit this property’s price, bedrooms and type.</p>
            )}
            <ul className="flex flex-col divide-y divide-[var(--ui-line)]">
              {matches.map(({ item: lead, reasons }) => (
                <li key={lead.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="min-w-0 flex-1">
                    <strong className="block text-sm">{lead.name}</strong>
                    <small className="!text-[var(--ui-muted)]">
                      {lead.stage} · {reasons.join(' · ')}
                    </small>
                  </span>
                  <button className={btn.small} onClick={() => onOpenLead(lead.id)}>
                    Open
                  </button>
                  <button className={btn.small} onClick={() => setWhatsappLead(lead)}>
                    WhatsApp
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </Dialog>
      {whatsappLead && (
        <WhatsAppComposer
          lead={whatsappLead}
          templates={templates}
          agentName={userName}
          property={property}
          onClose={() => setWhatsappLead(null)}
        />
      )}
      {sharing && (
        <ShareDialog property={property} leads={leads} userName={userName} onClose={() => setSharing(false)} notify={notify} />
      )}
      {brochure && (
        <BrochureDialog
          property={property}
          leads={leads}
          agent={{ name: userName, email: userEmail }}
          onClose={() => setBrochure(false)}
          notify={notify}
        />
      )}
      {calculator && (
        <MortgageCalculator
          title={property.title}
          price={property.priceAED}
          paymentPlan={property.paymentPlan}
          offPlan={property.market === 'off-plan'}
          onClose={() => setCalculator(false)}
          notify={notify}
        />
      )}
    </>
  )
}

function PdfIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" strokeLinejoin="round" />
      <path d="M14 3v5h5M9 13h6M9 17h4" strokeLinecap="round" />
    </svg>
  )
}

/**
 * The property brochure (a one-page PDF with photos, price and details): shared
 * from the phone's share menu, or downloaded on a computer. Made on the device.
 */
function BrochureDialog({
  property,
  leads,
  agent,
  onClose,
  notify,
}: {
  property: PropertyItem
  leads: Lead[]
  agent: { name: string; email: string }
  onClose: () => void
  notify: (message: string) => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [leadId, setLeadId] = useState('')
  const [busy, setBusy] = useState(false)
  const [canShare] = useState(nativeShare)
  const matching = useMemo(() => matchLeadsForProperty(property, leads).map((match) => match.item), [property, leads])
  const others = useMemo(
    () => leads.filter((lead) => !matching.some((match) => match.id === lead.id) && lead.stage !== 'Lost').sort((a, b) => a.name.localeCompare(b.name)),
    [leads, matching],
  )

  // Made as soon as the dialog opens, so the Share tap can open the share menu straight away.
  useEffect(() => {
    let live = true
    void import('@/lib/brochure-images')
      .then(({ makeBrochure }) => makeBrochure(property, agent, brochureFileName(property)))
      .then((made) => live && setFile(made))
      .catch(() => live && setError('The brochure couldn’t be made. Please try again.'))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opened dialog
  }, [property.id])

  const logSent = async () => {
    if (!leadId) return
    const lead = leads.find((item) => String(item.id) === leadId)
    const result = await saveActivityAction(lead?.id ?? leadId, 'note', `Sent the brochure for ${property.title}`)
    if (!result.ok) setError(`Sent, but the timeline note failed: ${result.error}`)
  }
  const download = async () => {
    if (!file) return
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = file.name
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
    await logSent()
    notify(leadId ? 'Brochure downloaded and noted on the lead’s timeline' : 'Brochure downloaded')
    onClose()
  }
  const share = async () => {
    if (!file) return
    setBusy(true)
    try {
      await navigator.share({ title: property.title, files: [file] })
    } catch (caught) {
      setBusy(false)
      if ((caught as DOMException)?.name === 'AbortError') return
      return setError('This phone couldn’t share the file. Use “Download” instead.')
    }
    setBusy(false)
    await logSent()
    notify(leadId ? 'Brochure shared and noted on the lead’s timeline' : 'Brochure shared')
    onClose()
  }
  const shareFiles = canShare && file && navigator.canShare?.({ files: [file] })

  return (
    <Dialog
      title={`Brochure · ${property.title}`}
      onClose={onClose}
      footer={
        <>
          {error && <ErrorText>{error}</ErrorText>}
          <button className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button className={shareFiles ? btn.secondary : btn.primary} disabled={!file} onClick={() => void download()}>
            {file ? 'Download PDF' : 'Making the brochure…'}
          </button>
          {shareFiles && (
            <button className={btn.primary} disabled={busy} onClick={() => void share()}>
              Share…
            </button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm">
          A one-page PDF with the photos, price, details{property.permitNumber ? ', permit number' : ''} and your name
          {agent.email ? ` and email (${agent.email})` : ''}, ready for WhatsApp or email. Notes and matching leads are never
          included.
        </p>
        <Field label="Sending to (optional)" hint="Notes it on the client’s timeline.">
          <select className={inputClass} value={leadId} onChange={(event) => setLeadId(event.target.value)} aria-label="Sending to">
            <option value="">Nobody in particular</option>
            {matching.length > 0 && (
              <optgroup label="Matching leads">
                {matching.map((lead) => (
                  <option key={lead.id} value={String(lead.id)}>
                    {lead.name}
                  </option>
                ))}
              </optgroup>
            )}
            {others.length > 0 && (
              <optgroup label="Other leads">
                {others.map((lead) => (
                  <option key={lead.id} value={String(lead.id)}>
                    {lead.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </Field>
        {file && <p className="text-xs !text-[var(--ui-muted)]">{file.name} · {Math.max(1, Math.round(file.size / 1024))} KB</p>}
      </div>
    </Dialog>
  )
}

/** "On Property Finder" / "On Bayut" when the property is ticked for a portal. */
function PortalPills({ property }: { property: PropertyItem }) {
  const live = property.status === 'available' && Boolean(property.permitNumber.trim())
  const tone = live ? 'green' : 'neutral'
  const hint = live ? '' : ' (paused)'
  return (
    <>
      {property.publishPropertyFinder && <Pill tone={tone}>Property Finder{hint}</Pill>}
      {property.publishBayut && <Pill tone={tone}>Bayut{hint}</Pill>}
    </>
  )
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** The phone's own share menu is used where there is one; computers copy the text. */
const nativeShare = () =>
  typeof navigator !== 'undefined' &&
  typeof navigator.share === 'function' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches

/**
 * Share a property: the phone's share menu (WhatsApp, email, ...) with the
 * photos as files and the details as text, so nothing in the CRM becomes
 * public. Optionally notes the share on a lead's timeline.
 */
function ShareDialog({
  property,
  leads,
  userName,
  onClose,
  notify,
}: {
  property: PropertyItem
  leads: Lead[]
  userName: string
  onClose: () => void
  notify: (message: string) => void
}) {
  const text = useMemo(() => propertyShareText(property, userName), [property, userName])
  const [canShare] = useState(nativeShare)
  const [leadId, setLeadId] = useState('')
  const [withPhotos, setWithPhotos] = useState(true)
  const [files, setFiles] = useState<File[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const photos = property.photos.slice(0, MAX_SHARED_PHOTOS)
  const matching = useMemo(() => matchLeadsForProperty(property, leads).map((match) => match.item), [property, leads])
  const others = useMemo(
    () =>
      leads
        .filter((lead) => !matching.some((match) => match.id === lead.id) && lead.stage !== 'Lost')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [leads, matching],
  )

  // Fetch the photos as soon as the dialog opens, so the Share tap can open the
  // share menu straight away (phones only allow it right after a tap).
  useEffect(() => {
    if (!canShare || photos.length === 0) return
    let cancelled = false
    void Promise.all(
      photos.map(async (photo, index) => {
        const response = await fetch(photo.url, { credentials: 'same-origin' })
        if (!response.ok) throw new Error('photo')
        const blob = await response.blob()
        return new File([blob], sharedPhotoName(property, index, blob.type), { type: blob.type || 'image/jpeg' })
      }),
    )
      .then((loaded) => !cancelled && setFiles(loaded))
      .catch(() => !cancelled && setFiles([]))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per opened dialog
  }, [canShare, property.id])

  const logShare = async () => {
    if (!leadId) return
    const lead = leads.find((item) => String(item.id) === leadId)
    const result = await saveActivityAction(lead?.id ?? leadId, 'note', shareActivityText(property))
    if (!result.ok) return setError(`Shared, but the timeline note failed: ${result.error}`)
    notify(`Shared with ${lead?.name ?? 'the client'} and noted on their timeline`)
  }
  const copy = async () => {
    setError('')
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      return setError('Copying is blocked in this browser. Select the text above and copy it.')
    }
    if (leadId) await logShare()
    else notify('Property details copied')
    onClose()
  }
  const share = async () => {
    setError('')
    const attach = withPhotos && files && files.length > 0 && navigator.canShare?.({ files }) ? files : undefined
    setBusy(true)
    try {
      await navigator.share({ title: property.title, text, ...(attach ? { files: attach } : {}) })
    } catch (caught) {
      setBusy(false)
      // Closing the share menu is not an error.
      if ((caught as DOMException)?.name === 'AbortError') return
      return setError(
        attach ? 'This phone couldn’t share the photos. Untick “Include photos” and try again.' : 'Sharing didn’t work. Use “Copy text” instead.',
      )
    }
    setBusy(false)
    if (leadId) await logShare()
    else notify('Property shared')
    onClose()
  }

  const photosLoading = canShare && withPhotos && photos.length > 0 && files === null

  return (
    <Dialog
      title={`Share ${property.title}`}
      onClose={onClose}
      footer={
        <>
          {error && <ErrorText>{error}</ErrorText>}
          <button className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          {canShare ? (
            <>
              <button className={btn.secondary} onClick={() => void copy()}>
                Copy text
              </button>
              <button className={btn.primary} disabled={busy || photosLoading} onClick={() => void share()}>
                {photosLoading ? 'Preparing photos…' : 'Share…'}
              </button>
            </>
          ) : (
            <button className={btn.primary} onClick={() => void copy()}>
              Copy details
            </button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Sharing with (optional)" hint="Notes the share on the client’s timeline.">
          <select className={inputClass} value={leadId} onChange={(event) => setLeadId(event.target.value)} aria-label="Sharing with">
            <option value="">Nobody in particular</option>
            {matching.length > 0 && (
              <optgroup label="Matching leads">
                {matching.map((lead) => (
                  <option key={lead.id} value={String(lead.id)}>
                    {lead.name}
                  </option>
                ))}
              </optgroup>
            )}
            {others.length > 0 && (
              <optgroup label="Other leads">
                {others.map((lead) => (
                  <option key={lead.id} value={String(lead.id)}>
                    {lead.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </Field>
        <pre aria-label="Message" className="whitespace-pre-wrap rounded-lg bg-[var(--ui-soft)] p-3 font-sans text-sm">
          {text}
        </pre>
        {photos.length > 0 &&
          (canShare ? (
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input type="checkbox" checked={withPhotos} onChange={(event) => setWithPhotos(event.target.checked)} />
              Include photos ({photos.length}
              {property.photos.length > photos.length ? ` of ${property.photos.length}` : ''}), sent as files
            </label>
          ) : (
            <p className="text-xs !text-[var(--ui-muted)]">
              Only the text is copied here. On the phone, Share also sends the photos.
            </p>
          ))}
      </div>
    </Dialog>
  )
}

const emptyForm = {
  title: '',
  developer: '',
  project: '',
  area: '',
  propertyType: 'apartment' as PropertyType,
  bedrooms: '1',
  bathrooms: '',
  sizeSqft: '',
  priceAED: '',
  market: 'ready' as PropertyMarket,
  status: 'available' as PropertyStatus,
  handover: '',
  paymentPlan: '',
  permitNumber: '',
  description: '',
  publishPropertyFinder: false,
  publishBayut: false,
}

export function PropertyForm({
  property,
  canDelete,
  canPublish = false,
  onClose,
  onSaved,
  onDeleted,
}: {
  property: PropertyItem | null
  canDelete: boolean
  /** Managers and admins choose which portals list the property. */
  canPublish?: boolean
  onClose: () => void
  onSaved: (property: PropertyItem) => void
  onDeleted: (id: string) => void
}) {
  const [form, setForm] = useState(() =>
    property
      ? {
          ...emptyForm,
          ...property,
          bedrooms: String(property.bedrooms),
          bathrooms: property.bathrooms ? String(property.bathrooms) : '',
          sizeSqft: property.sizeSqft ? String(property.sizeSqft) : '',
          priceAED: String(property.priceAED),
        }
      : emptyForm,
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (key: keyof typeof emptyForm) => (event: { target: { value: string } }) =>
    setForm((current) => ({ ...current, [key]: event.target.value }))
  const num = (value: string) => (value.trim() === '' ? null : Number(value))

  const save = async () => {
    setSaving(true)
    const result = await savePropertyAction({
      id: property?.id,
      title: form.title,
      developer: form.developer,
      project: form.project,
      area: form.area,
      propertyType: form.propertyType,
      bedrooms: Number(form.bedrooms),
      bathrooms: num(form.bathrooms),
      sizeSqft: num(form.sizeSqft),
      priceAED: Number(form.priceAED),
      market: form.market,
      status: form.status,
      handover: form.handover,
      paymentPlan: form.paymentPlan,
      permitNumber: form.permitNumber,
      description: form.description,
      publishPropertyFinder: form.publishPropertyFinder,
      publishBayut: form.publishBayut,
    })
    setSaving(false)
    if (!result.ok) return setError(result.error)
    onSaved(result.data)
  }

  return (
    <Dialog
      title={property ? 'Edit property' : 'Add property'}
      onClose={onClose}
      wide
      footer={
        <>
          {error && <ErrorText>{error}</ErrorText>}
          {property && canDelete && (
            <button
              className={`${btn.danger} mr-auto`}
              onClick={async () => {
                if (!(await confirmAction({ title: `Delete ${property.title}?`, message: 'This can’t be undone.', confirmLabel: 'Delete property', danger: true }))) return
                const result = await deletePropertyAction(property.id)
                if (!result.ok) return setError(result.error)
                onDeleted(property.id)
              }}
            >
              Delete
            </button>
          )}
          <button className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button className={btn.primary} disabled={saving} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save property'}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="md:col-span-2">
          <Field label="Title">
            <input className={inputClass} value={form.title} onChange={set('title')} placeholder="e.g. Marina Vista · Tower 2, 2BR" />
          </Field>
        </div>
        <Field label="Price (AED)">
          <input className={inputClass} type="number" inputMode="numeric" min={0} value={form.priceAED} onChange={set('priceAED')} />
        </Field>
        <Field label="Area / community">
          <input className={inputClass} list="property-areas" value={form.area} onChange={set('area')} placeholder="e.g. Dubai Marina" />
          <datalist id="property-areas">
            {areas.map((item) => (
              <option value={item} key={item} />
            ))}
          </datalist>
        </Field>
        <Field label="Type">
          <select className={inputClass} value={form.propertyType} onChange={set('propertyType')}>
            {Object.entries(PROPERTY_TYPE_LABELS).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Bedrooms" hint="0 for a studio">
          <input className={inputClass} type="number" inputMode="numeric" min={0} max={20} value={form.bedrooms} onChange={set('bedrooms')} />
        </Field>
        <Field label="Bathrooms">
          <input className={inputClass} type="number" inputMode="numeric" min={0} max={20} value={form.bathrooms} onChange={set('bathrooms')} />
        </Field>
        <Field label="Size (sq ft)">
          <input className={inputClass} type="number" inputMode="numeric" min={0} value={form.sizeSqft} onChange={set('sizeSqft')} />
        </Field>
        <Field label="Market">
          <select className={inputClass} value={form.market} onChange={set('market')}>
            {Object.entries(PROPERTY_MARKET_LABELS).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <select className={inputClass} value={form.status} onChange={set('status')}>
            {Object.entries(PROPERTY_STATUS_LABELS).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Developer">
          <input className={inputClass} value={form.developer} onChange={set('developer')} placeholder="e.g. Emaar" />
        </Field>
        <Field label="Project">
          <input className={inputClass} value={form.project} onChange={set('project')} />
        </Field>
        <Field label="Handover" hint="Off-plan, e.g. Q4 2027">
          <input className={inputClass} value={form.handover} onChange={set('handover')} />
        </Field>
        <Field label="Payment plan">
          <input className={inputClass} value={form.paymentPlan} onChange={set('paymentPlan')} placeholder="e.g. 60/40" />
        </Field>
        <Field label="Permit no." hint="DLD / Trakheesi advertising permit">
          <input className={inputClass} value={form.permitNumber} onChange={set('permitNumber')} />
        </Field>
        <div className="md:col-span-3">
          <Field label="Description">
            <textarea className={`${inputClass} min-h-24`} value={form.description} onChange={set('description')} />
          </Field>
        </div>
        {canPublish && (
          <fieldset className="flex flex-col gap-2 rounded-lg border border-[var(--ui-line)] p-3 md:col-span-3">
            <legend className="px-1 text-xs font-semibold">List on the portals</legend>
            <div className="flex flex-wrap gap-4">
              {(['publishPropertyFinder', 'publishBayut'] as const).map((key) => (
                <label key={key} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={form[key]}
                    onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.checked }))}
                  />
                  {PORTAL_LABELS[key === 'publishBayut' ? 'bayut' : 'property-finder']}
                </label>
              ))}
            </div>
            <small className="text-xs !text-[var(--ui-muted)]">
              Sent automatically through the portal feed while the property is Available and has a permit number. Reserved
              or sold properties come off the portals at their next update.
            </small>
          </fieldset>
        )}
      </div>
    </Dialog>
  )
}

/** Photos of a property: a large view, thumbnails, and (for editors) add, cover and remove. */
function PhotoGallery({
  property,
  editable,
  onChanged,
  notify,
}: {
  property: PropertyItem
  editable: boolean
  onChanged: (photos: PropertyPhoto[]) => void
  notify: (message: string) => void
}) {
  const [selected, setSelected] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const photos = property.photos
  const current = photos[Math.min(selected, photos.length - 1)]
  if (!photos.length && !editable) return null

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    setError('')
    let latest: PropertyPhoto[] | null = null
    for (const file of Array.from(files)) {
      const form = new FormData()
      form.set('propertyId', property.id)
      form.set('file', file)
      const result = await uploadPropertyPhotoAction(form)
      if (!result.ok) {
        setError(`${file.name}: ${result.error}`)
        break
      }
      latest = result.data
    }
    setBusy(false)
    if (latest) {
      onChanged(latest)
      notify('Photos added')
    }
  }

  return (
    <section className="flex flex-col gap-2" aria-label="Photos">
      {current && (
        // eslint-disable-next-line @next/next/no-img-element -- private, permission-checked image
        <img src={current.url} alt={`${property.title}, photo ${selected + 1}`} className="aspect-[16/9] w-full rounded-xl object-cover" />
      )}
      {photos.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {photos.map((photo, index) => (
            <button
              key={photo.id}
              onClick={() => setSelected(index)}
              aria-label={`Photo ${index + 1}`}
              aria-pressed={index === selected}
              className={`shrink-0 overflow-hidden rounded-lg border-2 ${index === selected ? 'border-[var(--ui-accent)]' : 'border-transparent'}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- private, permission-checked image */}
              <img src={photo.url} alt="" loading="lazy" className="h-14 w-20 object-cover" />
            </button>
          ))}
        </div>
      )}
      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          <label className={`${btn.small} cursor-pointer`}>
            {busy ? 'Uploading…' : photos.length ? '+ Add photos' : '+ Add photos (JPEG, PNG or WebP)'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="sr-only"
              disabled={busy}
              aria-label="Add photos"
              onChange={(event) => {
                void upload(event.target.files)
                event.target.value = ''
              }}
            />
          </label>
          {current && selected > 0 && (
            <button
              className={btn.small}
              onClick={async () => {
                const result = await setCoverPhotoAction(current.id)
                if (!result.ok) return setError(result.error)
                onChanged(result.data)
                setSelected(0)
              }}
            >
              Make cover
            </button>
          )}
          {current && (
            <button
              className={btn.small}
              onClick={async () => {
                if (!(await confirmAction({ title: 'Remove this photo?', confirmLabel: 'Remove photo', danger: true }))) return
                const result = await deletePropertyPhotoAction(current.id)
                if (!result.ok) return setError(result.error)
                onChanged(result.data)
                setSelected(0)
              }}
            >
              Remove photo
            </button>
          )}
        </div>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </section>
  )
}
