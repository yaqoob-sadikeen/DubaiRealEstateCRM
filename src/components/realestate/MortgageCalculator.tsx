'use client'

// Mortgage and payment-plan calculator, opened from a property or a deal
// (desktop and phone). Estimates for a first conversation with the client; the
// rules and fees are in src/lib/mortgage.ts.

import { useMemo, useState } from 'react'
import {
  calculateMortgage,
  calculatorText,
  MAX_YEARS,
  planAmounts,
  planFromText,
  type Buyer,
  type MortgageInput,
  type PlanRow,
} from '@/lib/mortgage'
import { btn, Dialog, Field, inputClass } from './ui'

const aed = (value: number) => `AED ${Math.round(value).toLocaleString('en-US')}`
const numberFrom = (value: string) => {
  const parsed = Number(value.replace(/[^\d.]/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}

export function CalculatorIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M8 7h8M8 11h2M12 11h2M16 11h0M8 15h2M12 15h2M8 18h2M12 18h4" strokeLinecap="round" />
    </svg>
  )
}

export function MortgageCalculator({
  title,
  price: startPrice,
  paymentPlan = '',
  offPlan: startOffPlan = false,
  onClose,
  notify,
}: {
  title: string
  price: number
  paymentPlan?: string
  offPlan?: boolean
  onClose: () => void
  notify: (message: string) => void
}) {
  const [tab, setTab] = useState<'mortgage' | 'plan'>(startOffPlan ? 'plan' : 'mortgage')
  const [priceText, setPriceText] = useState(String(Math.round(startPrice || 0)))
  const [buyer, setBuyer] = useState<Buyer>('resident')
  const [firstHome, setFirstHome] = useState(true)
  const [offPlan, setOffPlan] = useState(startOffPlan)
  const [downText, setDownText] = useState('')
  const [rateText, setRateText] = useState('4.25')
  const [yearsText, setYearsText] = useState(String(MAX_YEARS))
  const [agencyText, setAgencyText] = useState(startOffPlan ? '0' : '2')
  const [plan, setPlan] = useState<PlanRow[]>(() => planFromText(paymentPlan))
  const price = numberFrom(priceText)

  const input: MortgageInput = {
    price,
    downPct: downText === '' ? NaN : numberFrom(downText),
    ratePct: numberFrom(rateText),
    years: numberFrom(yearsText) || MAX_YEARS,
    buyer,
    firstHome,
    offPlan,
    agencyPct: numberFrom(agencyText),
  }
  const result = useMemo(() => calculateMortgage(input), [JSON.stringify(input)]) // eslint-disable-line react-hooks/exhaustive-deps
  const planned = planAmounts(price, plan)

  const copy = async () => {
    const text = calculatorText({
      title,
      price,
      mortgage: tab === 'mortgage' ? { input, result } : null,
      plan: tab === 'plan' ? plan : null,
    })
    try {
      await navigator.clipboard.writeText(text)
      notify('Calculation copied: paste it into WhatsApp or an email')
    } catch {
      notify('Copying is blocked in this browser')
    }
  }

  return (
    <Dialog
      title={`Calculator · ${title}`}
      onClose={onClose}
      wide
      footer={
        <>
          <small className="mr-auto !text-[var(--ui-muted)]">Estimates only: bank approval, rates and fees may differ.</small>
          <button className={btn.secondary} onClick={onClose}>
            Close
          </button>
          <button className={btn.primary} onClick={() => void copy()} disabled={!price}>
            Copy for the client
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="calc-tabs" role="tablist" aria-label="Calculator">
          {(
            [
              ['mortgage', 'Mortgage'],
              ['plan', 'Payment plan'],
            ] as const
          ).map(([key, label]) => (
            <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'is-active' : ''} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </div>
        <Field label="Price (AED)">
          <input className={inputClass} inputMode="numeric" value={priceText} onChange={(event) => setPriceText(event.target.value)} />
        </Field>

        {tab === 'mortgage' && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Field label="Buyer">
                <select className={inputClass} value={buyer} onChange={(event) => setBuyer(event.target.value as Buyer)}>
                  <option value="resident">Resident / expat</option>
                  <option value="national">UAE national</option>
                </select>
              </Field>
              <Field label={`Down payment % (min ${result.minDownPct})`}>
                <input
                  className={inputClass}
                  inputMode="decimal"
                  placeholder={String(result.minDownPct)}
                  value={downText}
                  onChange={(event) => setDownText(event.target.value)}
                />
              </Field>
              <Field label="Interest rate % a year">
                <input className={inputClass} inputMode="decimal" value={rateText} onChange={(event) => setRateText(event.target.value)} />
              </Field>
              <Field label={`Years (max ${MAX_YEARS})`}>
                <input className={inputClass} inputMode="numeric" value={yearsText} onChange={(event) => setYearsText(event.target.value)} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" className="h-4 w-4 accent-[var(--ui-accent)]" checked={firstHome} onChange={(event) => setFirstHome(event.target.checked)} />
                First home
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" className="h-4 w-4 accent-[var(--ui-accent)]" checked={offPlan} onChange={(event) => setOffPlan(event.target.checked)} />
                Off-plan (banks lend up to 50%)
              </label>
              <label className="flex items-center gap-2">
                Agency fee %
                <input className={`${inputClass} !w-16`} inputMode="decimal" aria-label="Agency fee %" value={agencyText} onChange={(event) => setAgencyText(event.target.value)} />
              </label>
            </div>
            {Number.isFinite(input.downPct) && input.downPct < result.minDownPct && (
              <p className="text-xs !text-[var(--tone-amber-fg)]">
                Banks need at least {result.minDownPct}% down for this buyer, so {result.minDownPct}% is used.
              </p>
            )}
            <div className="calc-result" aria-live="polite">
              <div>
                <span>Monthly payment</span>
                <strong>{aed(result.monthly)}</strong>
              </div>
              <div>
                <span>Loan</span>
                <strong>{aed(result.loan)}</strong>
              </div>
              <div>
                <span>Down payment ({result.downPct}%)</span>
                <strong>{aed(result.downPayment)}</strong>
              </div>
              <div>
                <span>Cash needed up front</span>
                <strong>{aed(result.cashNeeded)}</strong>
              </div>
            </div>
            <table className="calc-table">
              <caption>Fees and charges (estimates)</caption>
              <tbody>
                {result.fees.map((fee) => (
                  <tr key={fee.label}>
                    <th scope="row">{fee.label}</th>
                    <td>{aed(fee.amount)}</td>
                  </tr>
                ))}
                <tr className="is-total">
                  <th scope="row">Total fees</th>
                  <td>{aed(result.feesTotal)}</td>
                </tr>
                <tr>
                  <th scope="row">Interest over {result.years} years</th>
                  <td>{aed(result.totalInterest)}</td>
                </tr>
              </tbody>
            </table>
          </>
        )}

        {tab === 'plan' && (
          <>
            <p className="text-xs !text-[var(--ui-muted)]">
              {paymentPlan ? `The developer’s plan: ${paymentPlan}. ` : ''}Change the steps to match the developer’s schedule.
            </p>
            <table className="calc-table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">%</th>
                  <th scope="col">Amount</th>
                  <th scope="col">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {planned.rows.map((row, index) => (
                  <tr key={index}>
                    <td>
                      <input
                        className={inputClass}
                        aria-label={`Step ${index + 1} name`}
                        value={row.label}
                        onChange={(event) => setPlan(plan.map((item, at) => (at === index ? { ...item, label: event.target.value } : item)))}
                      />
                    </td>
                    <td>
                      <input
                        className={`${inputClass} !w-20`}
                        inputMode="decimal"
                        aria-label={`Step ${index + 1} percent`}
                        value={row.pct}
                        onChange={(event) =>
                          setPlan(plan.map((item, at) => (at === index ? { ...item, pct: numberFrom(event.target.value) } : item)))
                        }
                      />
                    </td>
                    <td>{aed(row.amount)}</td>
                    <td>
                      <button type="button" className={btn.small} aria-label={`Remove step ${index + 1}`} onClick={() => setPlan(plan.filter((_, at) => at !== index))}>
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
                <tr className="is-total">
                  <th scope="row">Total</th>
                  <td>{planned.totalPct}%</td>
                  <td>{aed((price * planned.totalPct) / 100)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
            {!planned.complete && (
              <p className="text-xs !text-[var(--tone-amber-fg)]">The steps add up to {planned.totalPct}%, not 100%.</p>
            )}
            <div>
              <button type="button" className={btn.secondary} onClick={() => setPlan([...plan, { label: 'Next payment', pct: 0 }])}>
                + Add a step
              </button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}
