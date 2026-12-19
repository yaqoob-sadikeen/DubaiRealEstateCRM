'use client'

import { useMemo, useState } from 'react'
import { periodOptions } from '@/lib/accounting-export'
import { accountingExportAction } from '@/lib/crm-actions'
import { btn, Dialog, ErrorText, Field, inputClass } from './ui'

/** Saves base64 file contents as a download in the browser. */
function download(filename: string, base64: string) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const url = URL.createObjectURL(
    new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/**
 * Deals → Export for accountant (managers: their team; the admin: everyone).
 * One Excel file for a month or a year: summary, deals closed, commission still
 * to receive, payouts to agents and what is owed to them.
 */
export function AccountsExport() {
  const [open, setOpen] = useState(false)
  const options = useMemo(() => periodOptions(), [])
  // Last month by default: what the accountant usually asks for.
  const [period, setPeriod] = useState(options.months[1]?.value ?? options.months[0].value)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const run = async () => {
    setBusy(true)
    setError('')
    setDone('')
    const result = await accountingExportAction(period)
    setBusy(false)
    if (!result.ok) return setError(result.error)
    download(result.data.filename, result.data.base64)
    setDone(
      `Downloaded ${result.data.filename}: ${result.data.deals} deal${result.data.deals === 1 ? '' : 's'} closed, ${result.data.payouts} payout${result.data.payouts === 1 ? '' : 's'} to agents.`,
    )
  }

  return (
    <>
      <button className={`${btn.secondary} ml-auto`} onClick={() => setOpen(true)}>
        Export for accountant
      </button>
      {open && (
        <Dialog
          title="Export for accountant"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button className={btn.secondary} onClick={() => setOpen(false)}>
                Close
              </button>
              <button className={btn.primary} disabled={busy} onClick={() => void run()}>
                {busy ? 'Preparing…' : 'Download Excel file'}
              </button>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            <Field label="Period">
              <select className={inputClass} value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Export period">
                <optgroup label="Months">
                  {options.months.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Years">
                  {options.years.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </Field>
            <div className="text-xs !text-[var(--ui-muted)]">
              <p className="mb-1">One Excel file with five sheets:</p>
              <ul className="ml-4 list-disc">
                <li>Summary: the totals for the period</li>
                <li>Deals closed in the period, with commission and the agent’s share</li>
                <li>Commission still to receive on every live deal</li>
                <li>Payouts to agents in the period, with bank references</li>
                <li>What is owed to agents today</li>
              </ul>
              <p className="mt-2">Amounts are in AED as recorded in the CRM, before VAT. Each download is noted in the audit log.</p>
            </div>
            {done && (
              <p role="status" className="text-xs font-semibold !text-[var(--tone-green-fg)]">
                {done}
              </p>
            )}
            {error && <ErrorText>{error}</ErrorText>}
          </div>
        </Dialog>
      )}
    </>
  )
}
