'use client'

import { useMemo, useState } from 'react'
import type { Role } from '@/data/mockData'
import { deletePayoutAction, recordPayoutAction } from '@/lib/crm-actions'
import type { DealItem } from '@/lib/crm-types'
import { agentCommission, agentOwed, agentPaid, agentPayable, payoutLimit, payoutsByAgent, payoutStatement } from '@/lib/deals'
import { dubaiDayKey, isoFromDubai } from '@/lib/dubai-time'
import { btn, Dialog, ErrorText, Field, inputClass, Pill } from './ui'
import { confirmAction } from '@/components/confirm'

const aed = (value: number) => `AED ${value.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
const dateOnly = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso))
const monthLabel = (month: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', month: 'long', year: 'numeric' }).format(new Date(`${month}-15T12:00:00+04:00`))

/** This month and the eleven before it (YYYY-MM, Dubai time), newest first. */
function recentMonths(now = new Date()) {
  const [year, month] = dubaiDayKey(now).split('-').map(Number)
  return Array.from({ length: 12 }, (_, back) => {
    const date = new Date(Date.UTC(year, month - 1 - back, 15))
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
  })
}

/**
 * "Agent payouts" inside a deal: what the agent has been paid, what is owed now
 * (their share of the commission received), and, for managers and the admin,
 * Record payout. Desktop and phone.
 */
export function DealPayouts({
  deal,
  role,
  onChanged,
  notify,
}: {
  deal: DealItem
  role: Role
  onChanged: (fresh: DealItem) => void
  notify: (message: string) => void
}) {
  const manages = role !== 'Agent'
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState('')
  const [reference, setReference] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const owed = agentOwed(deal)
  const limit = payoutLimit(deal)

  const start = () => {
    setAmount(String(owed > 0 ? owed : limit))
    setDate(dubaiDayKey(new Date()))
    setReference('')
    setError('')
    setOpen(true)
  }
  const save = async () => {
    setSaving(true)
    setError('')
    const result = await recordPayoutAction(deal.id, {
      amountAED: Number(amount.replace(/,/g, '')),
      paidAt: date ? isoFromDubai(date, '12:00') : null,
      reference,
    })
    setSaving(false)
    if (!result.ok) return setError(result.error)
    onChanged(result.data)
    setOpen(false)
    notify(`Payout recorded for ${deal.agentName || 'the agent'}`)
  }

  return (
    <section className="ui-scope deal-payouts" aria-label="Agent payouts">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold !text-[var(--ui-accent-text)]">Agent payouts</h3>
        {manages && limit > 0 && (
          <button className={btn.small} onClick={start}>
            + Record payout
          </button>
        )}
      </div>
      <p className="mb-2 text-xs !text-[var(--ui-muted)]">
        Share {aed(agentCommission(deal))} · payable now {aed(agentPayable(deal))} (of the commission received) · paid{' '}
        {aed(agentPaid(deal))}
        {owed > 0 ? (
          <>
            {' '}
            · <strong className="!text-[var(--tone-amber-fg)]">owed {aed(owed)}</strong>
          </>
        ) : null}
      </p>
      {deal.payouts.length === 0 ? (
        <p className="text-xs !text-[var(--ui-muted)]">No payouts yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-[var(--ui-line)]">
          {deal.payouts.map((payout) => (
            <li key={payout.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
              <span className="min-w-0 flex-1">
                <strong className="block text-sm">{aed(payout.amountAED)}</strong>
                <span className="!text-[var(--ui-muted)]">
                  Paid {dateOnly(payout.paidAt)}
                  {payout.reference ? ` · ${payout.reference}` : ''}
                  {payout.recordedBy ? ` · recorded by ${payout.recordedBy}` : ''}
                </span>
              </span>
              <Pill tone="green">Paid</Pill>
              {manages && (
                <button
                  className={btn.small}
                  aria-label={`Remove the payout of ${aed(payout.amountAED)}`}
                  onClick={async () => {
                    if (!(await confirmAction({ title: `Remove the payout of ${aed(payout.amountAED)}?`, message: 'Only do this if it was recorded by mistake.', confirmLabel: 'Remove payout', danger: true }))) return
                    const result = await deletePayoutAction(deal.id, payout.id)
                    if (!result.ok) return setError(result.error)
                    onChanged(result.data)
                    notify('Payout removed')
                  }}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && !open && <ErrorText>{error}</ErrorText>}
      {open && (
        <Dialog
          title="Record payout"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button className={btn.secondary} onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className={btn.primary} disabled={saving} onClick={() => void save()}>
                {saving ? 'Saving…' : 'Save payout'}
              </button>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            <p className="text-xs !text-[var(--ui-muted)]">
              Commission paid to {deal.agentName || 'the agent'} for {deal.title}. Owed now {aed(owed)}; at most {aed(limit)} (the rest of
              their share).
            </p>
            <Field label="Amount (AED)">
              <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field label="Paid on">
              <input className={inputClass} type="date" value={date} max={dubaiDayKey(new Date())} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Reference" hint="e.g. the bank transfer reference">
              <input className={inputClass} value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} />
            </Field>
            {error && <ErrorText>{error}</ErrorText>}
          </div>
        </Dialog>
      )}
    </section>
  )
}

/**
 * "Commission payouts" on the Deals page: per agent, their share of the
 * commission received, what was paid and what is owed, with a monthly statement
 * to print or save as PDF. Agents see only their own. Desktop and phone.
 */
export function PayoutsPanel({ deals, role }: { deals: DealItem[]; role: Role }) {
  const rows = useMemo(() => payoutsByAgent(deals), [deals])
  const [statementFor, setStatementFor] = useState<{ agentId: string; agentName: string } | null>(null)
  if (rows.length === 0) return null
  const totalOwed = rows.reduce((sum, row) => sum + row.owed, 0)

  return (
    <section className="ui-scope payouts-panel rounded-xl border border-[var(--ui-line)] p-4" aria-label="Commission payouts">
      <h2 className="text-sm font-semibold !text-[var(--ui-accent-text)]">{role === 'Agent' ? 'Your commission payouts' : 'Commission payouts'}</h2>
      <p className="mb-2 text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">
        The agent’s share of commission the company has received, what has been paid, and what is owed now
        {totalOwed > 0 && role !== 'Agent' ? ` (${aed(Math.round(totalOwed * 100) / 100)} in all)` : ''}.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-xs">
          <thead>
            <tr>
              {['Agent', 'Payable', 'Paid', 'Owed', 'Last paid', ''].map((cell, index) => (
                <th
                  key={cell || 'actions'}
                  className={`border-b border-[var(--ui-line)] px-2 py-2 font-semibold !text-[var(--ui-muted)] ${index && index < 4 ? 'text-right' : 'text-left'}`}
                >
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.agentId}>
                <td className="border-b border-[var(--ui-line)] px-2 py-2 font-semibold">{row.agentName || 'Former staff'}</td>
                <td className="border-b border-[var(--ui-line)] px-2 py-2 text-right tabular-nums">{aed(row.payable)}</td>
                <td className="border-b border-[var(--ui-line)] px-2 py-2 text-right tabular-nums">{aed(row.paid)}</td>
                <td className="border-b border-[var(--ui-line)] px-2 py-2 text-right font-semibold tabular-nums">
                  {row.owed > 0 ? <span className="!text-[var(--tone-amber-fg)]">{aed(row.owed)}</span> : aed(0)}
                </td>
                <td className="border-b border-[var(--ui-line)] px-2 py-2">{row.lastPaidAt ? dateOnly(row.lastPaidAt) : '—'}</td>
                <td className="border-b border-[var(--ui-line)] px-2 py-2 text-right">
                  <button
                    className={btn.small}
                    onClick={() => setStatementFor({ agentId: row.agentId, agentName: row.agentName })}
                    aria-label={`Statement for ${row.agentName || 'former staff'}`}
                  >
                    Statement
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {statementFor && <StatementDialog deals={deals} {...statementFor} onClose={() => setStatementFor(null)} />}
    </section>
  )
}

function StatementDialog({ deals, agentId, agentName, onClose }: { deals: DealItem[]; agentId: string; agentName: string; onClose: () => void }) {
  const months = useMemo(() => recentMonths(), [])
  const [month, setMonth] = useState(months[0])
  const statement = useMemo(() => payoutStatement(deals, agentId, month), [deals, agentId, month])
  const cell = 'border-b border-[var(--ui-line)] px-2 py-1.5'

  return (
    <Dialog
      title="Commission statement"
      wide
      onClose={onClose}
      footer={
        <>
          <button className={btn.secondary} onClick={onClose}>
            Close
          </button>
          <button className={btn.primary} onClick={() => window.print()}>
            Print or save as PDF
          </button>
        </>
      }
    >
      <div className="print-statement flex flex-col gap-4 text-sm">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[length:calc(11px*var(--text-scale))] font-semibold tracking-wide !text-[var(--ui-muted)]">SVISH REALTY · COMMISSION STATEMENT</p>
            <h3 className="text-lg font-semibold">{agentName || 'Former staff'}</h3>
            <p className="text-xs !text-[var(--ui-muted)]">{monthLabel(month)}</p>
          </div>
          <label className="no-print flex flex-col gap-1 text-xs font-semibold">
            Month
            <select className={inputClass} value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Statement month">
              {months.map((item) => (
                <option key={item} value={item}>
                  {monthLabel(item)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <section aria-label="Paid this month">
          <h4 className="mb-1 text-xs font-semibold !text-[var(--ui-accent-text)]">Paid in {monthLabel(month)}</h4>
          {statement.paid.length === 0 ? (
            <p className="text-xs !text-[var(--ui-muted)]">Nothing was paid this month.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr>
                  {['Date', 'Deal', 'Client', 'Reference', 'Amount'].map((head, index) => (
                    <th key={head} className={`${cell} font-semibold !text-[var(--ui-muted)] ${index === 4 ? 'text-right' : 'text-left'}`}>
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {statement.paid.map((row, index) => (
                  <tr key={`${row.dealId}-${index}`}>
                    <td className={cell}>{dateOnly(row.paidAt)}</td>
                    <td className={cell}>{row.dealTitle}</td>
                    <td className={cell}>{row.client}</td>
                    <td className={cell}>{row.reference || '—'}</td>
                    <td className={`${cell} text-right tabular-nums`}>{aed(row.amountAED)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="px-2 py-1.5 font-semibold" colSpan={4}>
                    Total paid
                  </td>
                  <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{aed(statement.paidTotal)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </section>

        <section aria-label="Still owed">
          <h4 className="mb-1 text-xs font-semibold !text-[var(--ui-accent-text)]">Still owed today</h4>
          {statement.owed.length === 0 ? (
            <p className="text-xs !text-[var(--ui-muted)]">Nothing is owed: every share of commission received has been paid.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr>
                  {['Deal', 'Client', 'Payable', 'Paid', 'Owed'].map((head, index) => (
                    <th key={head} className={`${cell} font-semibold !text-[var(--ui-muted)] ${index >= 2 ? 'text-right' : 'text-left'}`}>
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {statement.owed.map((row) => (
                  <tr key={row.dealId}>
                    <td className={cell}>{row.dealTitle}</td>
                    <td className={cell}>{row.client}</td>
                    <td className={`${cell} text-right tabular-nums`}>{aed(row.payable)}</td>
                    <td className={`${cell} text-right tabular-nums`}>{aed(row.paid)}</td>
                    <td className={`${cell} text-right tabular-nums`}>{aed(row.owed)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="px-2 py-1.5 font-semibold" colSpan={4}>
                    Total owed
                  </td>
                  <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{aed(statement.owedTotal)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </section>
        <p className="text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">Amounts in AED. Prepared {dateOnly(new Date().toISOString())}.</p>
      </div>
    </Dialog>
  )
}
