'use client'

import { useEffect, useRef, useState } from 'react'
import type { Lead } from '@/data/mockData'
import { idExpiryStatus, KYC_CHECKS, kycComplete, kycDoneCount, kycNeedsReview } from '@/lib/compliance'
import { saveKycAction, uploadProtectedDocumentAction } from '@/lib/crm-actions'
import {
  ID_TYPE_LABELS,
  RISK_LEVEL_LABELS,
  type IdType,
  type KycIdDetails,
  type KycRecord,
  type LeadDocument,
  type RiskLevel,
} from '@/lib/crm-types'
import { formatDateTime } from '@/lib/dubai-time'
import type { MrzResult } from '@/lib/mrz'
import { btn, ErrorText, inputClass, Pill } from './ui'

/** Know-your-customer checklist for a lead: who checked what, and when. */
export function KycPanel({
  lead,
  record,
  onSaved,
  onDocumentSaved,
  notify,
}: {
  lead: Lead
  record: KycRecord
  onSaved: (record: KycRecord) => void
  /** The scanned ID photo, saved to the lead's documents. */
  onDocumentSaved?: (document: LeadDocument) => void
  notify: (message: string) => void
}) {
  const idOf = (r: KycRecord): KycIdDetails => ({
    idType: r.idType,
    idNumber: r.idNumber,
    idExpiry: r.idExpiry,
    dateOfBirth: r.dateOfBirth,
    idNationality: r.idNationality,
  })
  const [id, setId] = useState<KycIdDetails>(idOf(record))
  const [scan, setScan] = useState<{ state: 'idle' | 'reading' | 'done' | 'none' | 'failed'; progress: number; result?: MrzResult }>({
    state: 'idle',
    progress: 0,
  })
  const [photo, setPhoto] = useState<File | null>(null)
  const [keepPhoto, setKeepPhoto] = useState(true)
  /** Finished scans (for tests and screen readers to tell one result from the next). */
  const [scans, setScans] = useState(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const [checks, setChecks] = useState<string[]>(Object.keys(record.checks))
  const [risk, setRisk] = useState<RiskLevel | ''>(record.riskLevel ?? '')
  const [funds, setFunds] = useState(record.sourceOfFunds)
  const [pep, setPep] = useState(record.pepMatch)
  const [sanctions, setSanctions] = useState(record.sanctionsMatch)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    setChecks(Object.keys(record.checks))
    setRisk(record.riskLevel ?? '')
    setFunds(record.sourceOfFunds)
    setPep(record.pepMatch)
    setSanctions(record.sanctionsMatch)
    setId(idOf(record))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record])
  const idChanged = (Object.keys(id) as Array<keyof KycIdDetails>).some((key) => (id[key] ?? null) !== (record[key] ?? null))
  const dirty =
    [...checks].sort().join() !== Object.keys(record.checks).sort().join() ||
    (risk || null) !== record.riskLevel ||
    funds !== record.sourceOfFunds ||
    pep !== record.pepMatch ||
    sanctions !== record.sanctionsMatch ||
    idChanged ||
    (photo !== null && keepPhoto)

  const scanPhoto = async (file: File) => {
    setPhoto(file)
    setScan({ state: 'reading', progress: 0 })
    try {
      const { scanIdDocument } = await import('@/lib/id-scan')
      const result = await scanIdDocument(file, (progress) => setScan((s) => ({ ...s, progress })))
      setScans((n) => n + 1)
      if (!result) return setScan({ state: 'none', progress: 1 })
      setId((current) => ({
        idType: result.documentType,
        idNumber: result.idNumber || current.idNumber,
        idExpiry: result.expiry || current.idExpiry,
        dateOfBirth: result.dateOfBirth || current.dateOfBirth,
        idNationality: result.nationality.length === 3 ? result.nationality : current.idNationality,
      }))
      setScan({ state: 'done', progress: 1, result })
    } catch {
      setScans((n) => n + 1)
      setScan({ state: 'failed', progress: 0 })
    }
  }

  const save = async () => {
    setSaving(true)
    const result = await saveKycAction(lead.id, {
      checks,
      riskLevel: risk || null,
      sourceOfFunds: funds,
      pepMatch: pep,
      sanctionsMatch: sanctions,
      id: { ...id, idType: id.idType },
    })
    if (!result.ok) {
      setSaving(false)
      return setError(result.error)
    }
    setError('')
    onSaved(result.data)
    let message = 'KYC checks saved'
    if (photo && keepPhoto) {
      const form = new FormData()
      form.set('leadId', String(lead.id))
      form.set('documentType', id.idType === 'passport' ? 'passport' : id.idType === 'emirates-id' ? 'emirates-id' : 'other')
      form.set('file', photo, photo.name || 'id-photo.jpg')
      const uploaded = await uploadProtectedDocumentAction(form)
      if (uploaded.ok) {
        onDocumentSaved?.(uploaded.data)
        message = 'KYC saved, ID photo added to documents'
      } else message = `KYC saved. The ID photo was not saved: ${uploaded.error}`
    }
    setPhoto(null)
    setScan({ state: 'idle', progress: 0 })
    setSaving(false)
    notify(message)
  }

  const done = kycDoneCount(record)
  const expiry = idExpiryStatus({ idExpiry: id.idExpiry })
  const scanned = scan.result

  return (
    <div className="ui-scope flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {kycComplete(record) ? (
          <Pill tone="green">KYC complete</Pill>
        ) : (
          <Pill tone="amber">
            {done} of {KYC_CHECKS.length} checks
          </Pill>
        )}
        {kycNeedsReview(record) && <Pill tone="red">Manager review needed</Pill>}
        {expiry?.state === 'expired' && <Pill tone="red">ID expired</Pill>}
        {expiry?.state === 'soon' && (
          <Pill tone="amber">ID expires in {expiry.days} {expiry.days === 1 ? 'day' : 'days'}</Pill>
        )}
      </div>
      <section
        className="flex flex-col gap-2 rounded-lg border border-[var(--ui-line)] p-2.5"
        aria-label="ID document"
        data-scans={scans}
      >
        <div className="flex items-center justify-between gap-2">
          <b className="text-xs font-semibold">ID document</b>
          <button
            type="button"
            className={btn.small}
            disabled={scan.state === 'reading'}
            onClick={() => fileInput.current?.click()}
          >
            {scan.state === 'reading' ? `Reading… ${Math.round(scan.progress * 100)}%` : 'Scan ID'}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            aria-label="ID photo"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void scanPhoto(file)
            }}
          />
        </div>
        {scan.state === 'idle' && !id.idNumber && (
          <small className="text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">
            Photograph the back of the Emirates ID or the passport photo page. It is read on this device; nothing is sent
            anywhere until you save.
          </small>
        )}
        {scan.state === 'reading' && (
          <small className="text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]" role="status">
            Reading the ID on this device… The first scan downloads the reader (about 7 MB).
          </small>
        )}
        {scan.state === 'done' && scanned && (
          <p
            role="status"
            className={`rounded-md px-2 py-1.5 text-[length:calc(11px*var(--text-scale))] ${scanned.valid ? 'bg-[var(--tone-green-bg)] !text-[var(--tone-green-fg)]' : 'bg-[var(--tone-amber-bg)] !text-[var(--tone-amber-fg)]'}`}
          >
            {scanned.valid
              ? 'Read from the ID and every check digit matched. Compare with the original (and the client’s name), then save.'
              : 'Some numbers could not be confirmed. Check each one against the ID before saving.'}
          </p>
        )}
        {(scan.state === 'none' || scan.state === 'failed') && (
          <p role="status" className="rounded-md bg-[var(--tone-amber-bg)] px-2 py-1.5 text-[length:calc(11px*var(--text-scale))] !text-[var(--tone-amber-fg)]">
            {scan.state === 'none'
              ? 'No machine-readable lines (<<<) found. Take the photo flat, in good light, with the whole card or page in view, or type the details.'
              : 'The ID could not be read on this device. Type the details instead.'}
          </p>
        )}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-semibold">
            ID type
            <select
              className={inputClass}
              value={id.idType ?? ''}
              onChange={(e) => setId({ ...id, idType: (e.target.value || null) as IdType | null })}
            >
              <option value="">Not recorded</option>
              {(Object.keys(ID_TYPE_LABELS) as IdType[]).map((type) => (
                <option key={type} value={type}>
                  {ID_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold">
            ID number
            <input
              className={inputClass}
              value={id.idNumber}
              onChange={(e) => setId({ ...id, idNumber: e.target.value })}
              placeholder={id.idType === 'emirates-id' ? '784-1990-1234567-1' : 'Passport number'}
              autoCapitalize="characters"
              spellCheck={false}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold">
            Expiry date
            <input className={inputClass} type="date" value={id.idExpiry} onChange={(e) => setId({ ...id, idExpiry: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold">
            Date of birth
            <input className={inputClass} type="date" value={id.dateOfBirth} onChange={(e) => setId({ ...id, dateOfBirth: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold">
            Nationality on ID
            <input
              className={inputClass}
              value={id.idNationality}
              maxLength={3}
              onChange={(e) => setId({ ...id, idNationality: e.target.value.toUpperCase() })}
              placeholder="e.g. IND"
              autoCapitalize="characters"
              spellCheck={false}
            />
          </label>
        </div>
        {photo && scan.state !== 'reading' && (
          <label className="flex items-center gap-1.5 text-xs">
            <input type="checkbox" checked={keepPhoto} onChange={(e) => setKeepPhoto(e.target.checked)} /> Save the photo to
            this lead’s documents
          </label>
        )}
      </section>
      <ul className="flex flex-col gap-1.5">
        {KYC_CHECKS.map((check) => {
          const saved = record.checks[check.key]
          return (
            <li key={check.key}>
              <label className="flex items-start gap-2 text-xs" title={check.hint}>
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={checks.includes(check.key)}
                  onChange={(e) =>
                    setChecks((items) => (e.target.checked ? [...items, check.key] : items.filter((key) => key !== check.key)))
                  }
                />
                <span>
                  <b className="font-semibold">{check.label}</b>
                  <small className="block !text-[var(--ui-muted)]">
                    {saved ? `${saved.by}, ${formatDateTime(saved.at)}` : check.hint}
                  </small>
                </span>
              </label>
            </li>
          )
        })}
      </ul>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-semibold">
          Risk level
          <select className={inputClass} value={risk} onChange={(e) => setRisk(e.target.value as RiskLevel | '')}>
            <option value="">Not assessed</option>
            {(Object.keys(RISK_LEVEL_LABELS) as RiskLevel[]).map((level) => (
              <option key={level} value={level}>
                {RISK_LEVEL_LABELS[level]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold">
          Source of funds
          <input className={inputClass} dir="auto" value={funds} onChange={(e) => setFunds(e.target.value)} placeholder="e.g. Salary and savings" />
        </label>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={pep} onChange={(e) => setPep(e.target.checked)} /> Politically exposed person
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={sanctions} onChange={(e) => setSanctions(e.target.checked)} /> Sanctions list match
        </label>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex items-center gap-2">
        <button className={btn.small} disabled={!dirty || saving} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save KYC'}
        </button>
        {record.updatedAt && (
          <small className="text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">
            Last updated by {record.updatedBy || 'staff'}, {formatDateTime(record.updatedAt)}
          </small>
        )}
      </div>
    </div>
  )
}
