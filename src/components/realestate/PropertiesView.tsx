'use client'

import { useMemo, useState } from 'react'
import { areas, type Lead, type Role } from '@/data/mockData'
import {
  deletePropertyAction,
  deletePropertyPhotoAction,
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
import { btn, Dialog, ErrorText, Field, inputClass, Pill } from './ui'
import { WhatsAppComposer } from './WhatsAppComposer'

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
      <dt className="text-[11px] !text-[var(--ui-muted)]">{label}</dt>
      <dd className="text-sm font-semibold">{value}</dd>
    </div>
  )
}

function PropertyDetail({
  property,
  leads,
  templates,
  userName,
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
  editable: boolean
  onEdit: () => void
  onOpenLead: (leadId: string | number) => void
  onClose: () => void
  onPhotosChanged: (photos: PropertyPhoto[]) => void
  notify: (message: string) => void
}) {
  const matches = matchLeadsForProperty(property, leads)
  const [whatsappLead, setWhatsappLead] = useState<Lead | null>(null)
  return (
    <>
      <Dialog
        title={property.title}
        onClose={onClose}
        wide
        footer={
          <>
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
    </>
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
}

export function PropertyForm({
  property,
  canDelete,
  onClose,
  onSaved,
  onDeleted,
}: {
  property: PropertyItem | null
  canDelete: boolean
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
                if (!window.confirm(`Delete ${property.title}?`)) return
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
                if (!window.confirm('Remove this photo?')) return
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
