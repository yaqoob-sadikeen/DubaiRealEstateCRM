'use client'

import { useEffect, useState } from 'react'
import type { Lead } from '@/data/mockData'
import { KYC_CHECKS, kycComplete, kycDoneCount, kycNeedsReview } from '@/lib/compliance'
import { saveKycAction } from '@/lib/crm-actions'
import { RISK_LEVEL_LABELS, type KycRecord, type RiskLevel } from '@/lib/crm-types'
import { formatDateTime } from '@/lib/dubai-time'
import { btn, ErrorText, inputClass, Pill } from './ui'

/** Know-your-customer checklist for a lead: who checked what, and when. */
export function KycPanel({
  lead,
  record,
  onSaved,
  notify,
}: {
  lead: Lead
  record: KycRecord
  onSaved: (record: KycRecord) => void
  notify: (message: string) => void
}) {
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
  }, [record])
  const dirty =
    [...checks].sort().join() !== Object.keys(record.checks).sort().join() ||
    (risk || null) !== record.riskLevel ||
    funds !== record.sourceOfFunds ||
    pep !== record.pepMatch ||
    sanctions !== record.sanctionsMatch

  const save = async () => {
    setSaving(true)
    const result = await saveKycAction(lead.id, { checks, riskLevel: risk || null, sourceOfFunds: funds, pepMatch: pep, sanctionsMatch: sanctions })
    setSaving(false)
    if (!result.ok) return setError(result.error)
    setError('')
    onSaved(result.data)
    notify('KYC checks saved')
  }

  const done = kycDoneCount(record)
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
      </div>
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
          <small className="text-[11px] !text-[var(--ui-muted)]">
            Last updated by {record.updatedBy || 'staff'}, {formatDateTime(record.updatedAt)}
          </small>
        )}
      </div>
    </div>
  )
}
