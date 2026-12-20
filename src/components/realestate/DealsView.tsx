'use client'

import { GalaxyButton } from '../GalaxyButton'
import { useMemo, useState } from 'react'
import type { DealSaved } from '@/app/(frontend)/deal-actions'
import type { Lead, Role, TeamMember } from '@/data/mockData'
import { deleteDealAction, deleteDealPaymentAction, saveDealAction, saveDealPaymentAction } from '@/lib/crm-actions'
import {
  DEAL_STAGE_LABELS,
  DEAL_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  type DealItem,
  type DealPayment,
  type DealStage,
  type DealType,
  type PaymentMethod,
  type PropertyItem,
} from '@/lib/crm-types'
import {
  agentCommission,
  AML_CASH_THRESHOLD_AED,
  amlReportMissing,
  amlReportNeeded,
  commissionByAgent,
  commissionFor,
  commissionSummary,
  DEAL_FLOW,
  DEFAULT_AGENT_SHARE_PCT,
  DEFAULT_COMMISSION_PCT,
  isOpenDeal,
  overduePayments,
} from '@/lib/deals'
import { isoFromDubai } from '@/lib/dubai-time'
import { formatMoney } from '@/lib/money'
import { AccountsExport } from './AccountsExport'
import { DealPayouts, PayoutsPanel } from './Payouts'
import { CalculatorIcon, MortgageCalculator } from './MortgageCalculator'
import { btn, Dialog, ErrorText, Field, inputClass, Pill } from './ui'
import { confirmAction } from '@/components/confirm'

const STAGE_TONE: Record<DealStage, 'blue' | 'amber' | 'green' | 'neutral'> = {
  reserved: 'blue',
  contract: 'amber',
  transfer: 'amber',
  completed: 'green',
  cancelled: 'neutral',
}

const aed = (value: number) => `AED ${Math.round(value).toLocaleString('en-US')}`
const dateOnly = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso)) : '—'
const dateKey = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(iso)) : ''

export type DealsShared = {
  deals: DealItem[]
  setDeals: React.Dispatch<React.SetStateAction<DealItem[]>>
  leads: Lead[]
  properties: PropertyItem[]
  members: TeamMember[]
  role: Role
  /** Applies side effects of a save: lead stage and property status. */
  onDealSaved: (result: DealSaved) => void
  /** After a deal is deleted: the lead, when its stage changed (back to Negotiation). */
  onDealDeleted: (deal: DealItem, lead: Lead | null) => void
  onOpenLead: (leadId: string) => void
  notify: (message: string) => void
}

/** The deals page: commission summary, filters, list and commission per agent. */
export function DealsView(props: DealsShared) {
  const { deals, role } = props
  const [stage, setStage] = useState<'open' | DealStage | ''>('open')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<DealItem | 'new' | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const yearStart = useMemo(() => new Date(`${new Date().getFullYear()}-01-01T00:00:00+04:00`), [])
  const summary = commissionSummary(deals, yearStart)
  const byAgent = commissionByAgent(deals, yearStart)
  const text = query.trim().toLowerCase()
  const shown = deals.filter(
    (deal) =>
      (stage === '' || (stage === 'open' ? isOpenDeal(deal) : deal.stage === stage)) &&
      (!text || `${deal.title} ${deal.leadName} ${deal.agentName} ${deal.propertyTitle}`.toLowerCase().includes(text)),
  )
  const flagged = deals.filter(amlReportMissing).length
  const open = deals.find((deal) => deal.id === openId) ?? null

  return (
    <div className="ui-scope flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Open deals" value={String(summary.openDeals)} note={`${formatMoney(summary.openValue)} in value`} />
        <Stat label="Commission in pipeline" value={formatMoney(summary.pipelineCommission)} note="From open deals" />
        <Stat label="Earned this year" value={formatMoney(summary.earnedCommission)} note={`${summary.completedDeals} completed`} />
        <Stat label="Still to receive" value={formatMoney(summary.outstandingCommission)} note={`${formatMoney(summary.receivedCommission)} received`} />
      </div>
      {flagged > 0 && (
        <p role="alert" className="rounded-lg border border-[var(--tone-amber-line)] bg-[var(--tone-amber-bg)] px-3 py-2 text-xs !text-[var(--tone-amber-fg)]">
          {flagged} deal{flagged === 1 ? '' : 's'} may need a goAML Real Estate Activity Report (cash of AED{' '}
          {AML_CASH_THRESHOLD_AED.toLocaleString('en-US')} or more, or virtual assets). Open the deal to record the report reference.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          className={`${inputClass} max-w-xs`}
          placeholder="Search deal, client, agent…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search deals"
        />
        <select className={`${inputClass} max-w-[12rem]`} value={stage} onChange={(e) => setStage(e.target.value as typeof stage)} aria-label="Deal stage">
          <option value="open">Open deals</option>
          <option value="">All deals</option>
          {(Object.keys(DEAL_STAGE_LABELS) as DealStage[]).map((item) => (
            <option key={item} value={item}>
              {DEAL_STAGE_LABELS[item]}
            </option>
          ))}
        </select>
        {role !== 'Agent' ? <AccountsExport /> : <span className="ml-auto" />}
        <button className={btn.primary} onClick={() => setEditing('new')}>
          + New deal
        </button>
      </div>
      {shown.length === 0 ? (
        <p className="py-8 text-center text-sm !text-[var(--ui-muted)]">
          {deals.length === 0
            ? 'No deals yet. Create one when a client reserves a unit, from here or from the lead.'
            : 'No deals match.'}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((deal) => (
            <li key={deal.id}>
              <DealRow deal={deal} onOpen={() => setOpenId(deal.id)} />
            </li>
          ))}
        </ul>
      )}
      {byAgent.length > 0 && (
        <section className="rounded-xl border border-[var(--ui-line)] p-4">
          <h2 className="text-sm font-semibold !text-[var(--ui-accent-text)]">
            {role === 'Agent' ? 'Your commission this year' : 'Commission by agent this year'}
          </h2>
          <p className="mb-2 text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">Completed deals; the agent’s share is paid once the company receives its commission.</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-xs">
              <thead>
                <tr className="!text-[var(--ui-muted)]">
                  {['Agent', 'Open', 'Completed', 'Company commission', 'Agent share', 'Agent share pending'].map((cell, index) => (
                    <th key={cell} className={`border-b border-[var(--ui-line)] px-2 py-2 font-semibold !text-[var(--ui-muted)] ${index ? 'text-right' : 'text-left'}`}>
                      {cell}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {byAgent.map((row) => (
                  <tr key={row.agentId}>
                    <td className="border-b border-[var(--ui-line)] px-2 py-2 font-semibold">{row.agentName || 'Former staff'}</td>
                    <td className="border-b border-[var(--ui-line)] px-2 py-2 text-right tabular-nums">{row.openDeals}</td>
                    <td className="border-b border-[var(--ui-line)] px-2 py-2 text-right tabular-nums">{row.completedDeals}</td>
                    <td className="border-b border-[var(--ui-line)] px-2 py-2 text-right tabular-nums">{aed(row.companyCommission)}</td>
                    <td className="border-b border-[var(--ui-line)] px-2 py-2 text-right tabular-nums">{aed(row.agentCommission)}</td>
                    <td className="border-b border-[var(--ui-line)] px-2 py-2 text-right tabular-nums">{aed(row.agentPending)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <PayoutsPanel deals={deals} role={role} />
      {open && (
        <DealDetail
          {...props}
          deal={open}
          onClose={() => setOpenId(null)}
          onEdit={() => {
            setEditing(open)
            setOpenId(null)
          }}
        />
      )}
      {editing && (
        <DealForm
          {...props}
          deal={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null)
            setOpenId(saved.deal.id)
          }}
        />
      )}
    </div>
  )
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <article className="flex flex-col gap-1 rounded-xl border border-[var(--ui-line)] bg-[var(--ui-surface)] p-3.5">
      <span className="text-[length:calc(11px*var(--text-scale))] font-semibold !text-[var(--ui-muted)]">{label}</span>
      <strong className="text-xl font-semibold">{value}</strong>
      {note && <small className="text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">{note}</small>}
    </article>
  )
}

/** One deal in a list (deals page and lead card). */
export function DealRow({ deal, onOpen }: { deal: DealItem; onOpen: () => void }) {
  const overdue = overduePayments(deal).length
  return (
    <button
      onClick={onOpen}
      className="flex w-full flex-col gap-1 rounded-xl border border-[var(--ui-line)] bg-[var(--ui-surface)] p-3 text-left"
    >
      <span className="flex flex-wrap items-center gap-2">
        <strong className="text-sm !text-[var(--ui-accent-text)]">{deal.title}</strong>
        <Pill tone={STAGE_TONE[deal.stage]}>{DEAL_STAGE_LABELS[deal.stage]}</Pill>
        {amlReportMissing(deal) && <Pill tone="amber">goAML report</Pill>}
        {overdue > 0 && <Pill tone="red">{overdue} payment{overdue === 1 ? '' : 's'} overdue</Pill>}
        {!deal.kycComplete && isOpenDeal(deal) && <Pill tone="amber">KYC incomplete</Pill>}
      </span>
      <span className="text-xs !text-[var(--ui-muted)]">
        {deal.leadName} · {DEAL_TYPE_LABELS[deal.dealType]} · {deal.agentName || '—'}
      </span>
      <span className="flex flex-wrap gap-x-4 text-xs">
        <span>
          {deal.dealType === 'rental' ? 'Rent' : 'Price'} <b>{formatMoney(deal.priceAED)}</b>
        </span>
        <span>
          Commission <b>{formatMoney(deal.commissionAED)}</b> ({deal.commissionPct}%)
        </span>
      </span>
    </button>
  )
}

/** A deal's details, stage, commission, compliance and payment schedule. */
export function DealDetail({
  deal,
  setDeals,
  role,
  onDealSaved,
  onDealDeleted,
  onOpenLead,
  notify,
  onClose,
  onEdit,
}: DealsShared & { deal: DealItem; onClose: () => void; onEdit: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [paymentOpen, setPaymentOpen] = useState<DealPayment | 'new' | null>(null)
  const [calculator, setCalculator] = useState(false)
  const manages = role !== 'Agent'
  const nextStage = isOpenDeal(deal) ? DEAL_FLOW[DEAL_FLOW.indexOf(deal.stage) + 1] : undefined
  const flagged = amlReportNeeded(deal)

  const replace = (fresh: DealItem) => setDeals((items) => items.map((item) => (item.id === fresh.id ? { ...fresh, leadName: fresh.leadName || item.leadName } : item)))

  const move = async (stage: DealStage) => {
    setBusy(true)
    const result = await saveDealAction({ ...toInput(deal), stage })
    setBusy(false)
    if (!result.ok) return setError(result.error)
    replace(result.data.deal)
    onDealSaved(result.data)
    notify(`${deal.title} moved to ${DEAL_STAGE_LABELS[stage]}`)
  }

  return (
    <>
      <Dialog
        title={deal.title}
        onClose={onClose}
        wide
        footer={
          <>
            {manages && (
              <button
                className={`${btn.danger} mr-auto`}
                onClick={async () => {
                  if (!(await confirmAction({ title: `Delete the deal ${deal.title}?`, message: 'Its payment schedule goes too.', confirmLabel: 'Delete deal', danger: true }))) return
                  const result = await deleteDealAction(deal.id)
                  if (!result.ok) return setError(result.error)
                  setDeals((items) => items.filter((item) => item.id !== deal.id))
                  onDealDeleted(deal, result.data.lead)
                  notify('Deal deleted')
                  onClose()
                }}
              >
                Delete
              </button>
            )}
            {deal.dealType !== 'rental' && (
              <button className={`${btn.secondary} ${manages ? '' : 'mr-auto'}`} onClick={() => setCalculator(true)}>
                <CalculatorIcon /> Calculator
              </button>
            )}
            <button className={btn.secondary} onClick={onClose}>
              Close
            </button>
            <button className={btn.primary} onClick={onEdit}>
              Edit deal
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={STAGE_TONE[deal.stage]}>{DEAL_STAGE_LABELS[deal.stage]}</Pill>
            <span className="text-xs !text-[var(--ui-muted)]">{DEAL_TYPE_LABELS[deal.dealType]}</span>
            <button className="text-xs font-semibold underline" onClick={() => onOpenLead(deal.leadId)}>
              {deal.leadName}
            </button>
          </div>

          <ol className="flex flex-wrap gap-1.5" aria-label="Deal progress">
            {DEAL_FLOW.map((step, index) => {
              const done = deal.stage !== 'cancelled' && DEAL_FLOW.indexOf(deal.stage) >= index
              return (
                <li
                  key={step}
                  aria-current={deal.stage === step ? 'step' : undefined}
                  className={`rounded-full px-3 py-1 text-[length:calc(11px*var(--text-scale))] font-semibold ${
                    done ? 'bg-[var(--ui-accent)] !text-white' : 'bg-[var(--ui-soft)] !text-[var(--ui-muted)]'
                  }`}
                >
                  {DEAL_STAGE_LABELS[step]}
                </li>
              )
            })}
          </ol>
          {deal.stage === 'cancelled' && <p className="text-xs">Cancelled: {deal.cancelReason}</p>}
          {nextStage && (
            <div className="flex flex-wrap gap-2">
              <button className={btn.primary} disabled={busy} onClick={() => void move(nextStage)}>
                Move to {DEAL_STAGE_LABELS[nextStage]}
              </button>
            </div>
          )}
          {error && <ErrorText>{error}</ErrorText>}

          {!deal.kycComplete && deal.stage !== 'cancelled' && (
            <p className="rounded-lg border border-[var(--tone-amber-line)] bg-[var(--tone-amber-bg)] px-3 py-2 text-xs !text-[var(--tone-amber-fg)]">
              The client’s KYC checklist isn’t complete.{' '}
              <button className="font-semibold !text-[var(--tone-amber-fg)] underline" onClick={() => onOpenLead(deal.leadId)}>
                Open the lead
              </button>{' '}
              to finish it.
            </p>
          )}
          {flagged && (
            <p className={`rounded-lg border px-3 py-2 text-xs ${deal.amlReportRef ? 'border-[var(--tone-green-line)] bg-[var(--tone-green-bg)] !text-[var(--tone-green-fg)]' : 'border-[var(--tone-amber-line)] bg-[var(--tone-amber-bg)] !text-[var(--tone-amber-fg)]'}`}>
              {deal.amlReportRef
                ? `goAML report recorded: ${deal.amlReportRef}`
                : `Paid ${deal.paymentMethod === 'virtual-assets' ? 'with virtual assets' : `with AED ${AML_CASH_THRESHOLD_AED.toLocaleString('en-US')} or more in cash`}: a Real Estate Activity Report on goAML may be required. Check with your compliance officer, then record the reference with “Edit deal”.`}
            </p>
          )}

          <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <Fact label={deal.dealType === 'rental' ? 'Annual rent' : 'Price'} value={aed(deal.priceAED)} />
            <Fact label="Commission" value={`${aed(deal.commissionAED)} (${deal.commissionPct}%)`} />
            <Fact label={`Agent share (${deal.agentSharePct}%)`} value={aed(agentCommission(deal))} />
            <Fact label="Commission received" value={aed(deal.commissionReceivedAED)} />
            <Fact label="Agent" value={deal.agentName || '—'} />
            <Fact label="Property" value={deal.propertyTitle || '—'} />
            <Fact label="Payment method" value={deal.paymentMethod ? PAYMENT_METHOD_LABELS[deal.paymentMethod] : '—'} />
            <Fact label="Expected closing" value={dateOnly(deal.expectedCloseAt)} />
            <Fact label={deal.stage === 'cancelled' ? 'Cancelled on' : 'Completed on'} value={dateOnly(deal.closedAt)} />
          </dl>
          {deal.notes && <p className="whitespace-pre-wrap text-sm" dir="auto">{deal.notes}</p>}

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold !text-[var(--ui-accent-text)]">Client payment schedule</h3>
              <button className={btn.small} onClick={() => setPaymentOpen('new')}>
                + Add payment
              </button>
            </div>
            {deal.payments.length === 0 && (
              <p className="text-xs !text-[var(--ui-muted)]">Add the booking deposit and instalments to get reminded when they’re due.</p>
            )}
            <ul className="flex flex-col divide-y divide-[var(--ui-line)]">
              {deal.payments.map((payment) => {
                const late = payment.status === 'pending' && payment.dueAt && new Date(payment.dueAt) < new Date()
                return (
                  <li key={payment.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
                    <span className="min-w-0 flex-1">
                      <strong className="block text-sm">{payment.label}</strong>
                      <span className="!text-[var(--ui-muted)]">
                        {aed(payment.amountAED)} · due {dateOnly(payment.dueAt)}
                        {payment.reference ? ` · ${payment.reference}` : ''}
                      </span>
                    </span>
                    {payment.status === 'received' ? (
                      <Pill tone="green">Received {dateOnly(payment.receivedAt)}</Pill>
                    ) : late ? (
                      <Pill tone="red">Overdue</Pill>
                    ) : (
                      <Pill>Pending</Pill>
                    )}
                    {payment.status === 'pending' && (
                      <button
                        className={btn.small}
                        onClick={async () => {
                          const result = await saveDealPaymentAction(deal.id, {
                            id: payment.id,
                            label: payment.label,
                            amountAED: payment.amountAED,
                            dueAt: payment.dueAt,
                            reference: payment.reference,
                            status: 'received',
                          })
                          if (!result.ok) return setError(result.error)
                          replace(result.data)
                          notify(`${payment.label} marked received`)
                        }}
                      >
                        Mark received
                      </button>
                    )}
                    <button className={btn.small} onClick={() => setPaymentOpen(payment)}>
                      Edit
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
          <DealPayouts deal={deal} role={role} onChanged={replace} notify={notify} />
        </div>
      </Dialog>
      {calculator && (
        <MortgageCalculator
          title={deal.title}
          price={deal.priceAED}
          offPlan={deal.dealType === 'off-plan'}
          onClose={() => setCalculator(false)}
          notify={notify}
        />
      )}
      {paymentOpen && (
        <PaymentForm
          deal={deal}
          payment={paymentOpen === 'new' ? null : paymentOpen}
          onClose={() => setPaymentOpen(null)}
          onSaved={(fresh) => {
            replace(fresh)
            setPaymentOpen(null)
          }}
        />
      )}
    </>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">{label}</dt>
      <dd className="text-sm font-semibold">{value}</dd>
    </div>
  )
}

function PaymentForm({
  deal,
  payment,
  onClose,
  onSaved,
}: {
  deal: DealItem
  payment: DealPayment | null
  onClose: () => void
  onSaved: (deal: DealItem) => void
}) {
  const [label, setLabel] = useState(payment?.label ?? (deal.payments.length === 0 ? 'Booking deposit' : ''))
  const [amount, setAmount] = useState(payment ? String(payment.amountAED) : '')
  const [due, setDue] = useState(dateKey(payment?.dueAt ?? null))
  const [reference, setReference] = useState(payment?.reference ?? '')
  const [received, setReceived] = useState(payment?.status === 'received')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const save = async () => {
    setSaving(true)
    const result = await saveDealPaymentAction(deal.id, {
      id: payment?.id,
      label,
      amountAED: Number(amount.replace(/,/g, '')),
      dueAt: due ? isoFromDubai(due, '12:00') : null,
      reference,
      status: received ? 'received' : 'pending',
    })
    setSaving(false)
    if (!result.ok) return setError(result.error)
    onSaved(result.data)
  }
  return (
    <Dialog
      title={payment ? 'Edit payment' : 'Add payment'}
      onClose={onClose}
      footer={
        <>
          {error && <ErrorText>{error}</ErrorText>}
          {payment && (
            <button
              className={`${btn.danger} mr-auto`}
              onClick={async () => {
                const result = await deleteDealPaymentAction(deal.id, payment.id)
                if (!result.ok) return setError(result.error)
                onSaved(result.data)
              }}
            >
              Remove
            </button>
          )}
          <button className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button className={btn.primary} disabled={saving} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save payment'}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="md:col-span-2">
          <Field label="What it’s for">
            <input className={inputClass} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Booking deposit 10%" />
          </Field>
        </div>
        <Field label="Amount (AED)">
          <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Due date">
          <input className={inputClass} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
        <Field label="Receipt / cheque reference">
          <input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-xs font-semibold">
          <input type="checkbox" checked={received} onChange={(e) => setReceived(e.target.checked)} /> Received
        </label>
      </div>
    </Dialog>
  )
}

const toInput = (deal: DealItem) => ({
  id: deal.id,
  leadId: deal.leadId,
  propertyId: deal.propertyId,
  title: deal.title,
  dealType: deal.dealType,
  stage: deal.stage,
  priceAED: deal.priceAED,
  commissionPct: deal.commissionPct,
  agentSharePct: deal.agentSharePct,
  commissionReceivedAED: deal.commissionReceivedAED,
  agentId: deal.agentId,
  paymentMethod: deal.paymentMethod,
  cashAmountAED: deal.cashAmountAED,
  amlReportRef: deal.amlReportRef,
  expectedCloseAt: deal.expectedCloseAt,
  cancelReason: deal.cancelReason,
  notes: deal.notes,
})

/** Create or edit a deal. With `lead` set the client is fixed (from the lead's page). */
export function DealForm({
  deal,
  lead: fixedLead = null,
  leads,
  properties,
  members,
  role,
  setDeals,
  onDealSaved,
  notify,
  onClose,
  onSaved,
  converting = false,
}: DealsShared & {
  deal: DealItem | null
  lead?: Lead | null
  onClose: () => void
  onSaved?: (saved: DealSaved) => void
  /** Opened from "Convert to deal": saving wins the lead. */
  converting?: boolean
}) {
  const manages = role !== 'Agent'
  const [leadId, setLeadId] = useState(deal?.leadId ?? (fixedLead ? String(fixedLead.id) : ''))
  const [leadQuery, setLeadQuery] = useState('')
  const [propertyId, setPropertyId] = useState(deal?.propertyId ?? '')
  const [title, setTitle] = useState(deal?.title ?? '')
  const [dealType, setDealType] = useState<DealType>(deal?.dealType ?? 'secondary')
  const [stage, setStage] = useState<DealStage>(deal?.stage ?? 'reserved')
  const [price, setPrice] = useState(deal ? String(deal.priceAED) : '')
  const [pct, setPct] = useState(deal ? String(deal.commissionPct) : String(DEFAULT_COMMISSION_PCT.secondary))
  const [pctTouched, setPctTouched] = useState(Boolean(deal))
  const [share, setShare] = useState(deal ? String(deal.agentSharePct) : String(DEFAULT_AGENT_SHARE_PCT))
  const [received, setReceived] = useState(deal ? String(deal.commissionReceivedAED) : '0')
  const [agentId, setAgentId] = useState(deal?.agentId ?? '')
  const [method, setMethod] = useState<PaymentMethod | ''>(deal?.paymentMethod ?? '')
  const [cash, setCash] = useState(deal?.cashAmountAED != null ? String(deal.cashAmountAED) : '')
  const [amlRef, setAmlRef] = useState(deal?.amlReportRef ?? '')
  const [closeDate, setCloseDate] = useState(dateKey(deal?.expectedCloseAt ?? null))
  const [cancelReason, setCancelReason] = useState(deal?.cancelReason ?? '')
  const [notes, setNotes] = useState(deal?.notes ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const lead = fixedLead ?? leads.find((item) => String(item.id) === leadId) ?? null
  const num = (value: string) => Number(value.replace(/,/g, ''))
  const priceValue = num(price)
  const commissionPreview = priceValue > 0 ? commissionFor(priceValue, num(pct) || 0) : 0
  const flagged = amlReportNeeded({
    dealType,
    priceAED: priceValue,
    paymentMethod: method || null,
    cashAmountAED: cash ? num(cash) : null,
    stage,
  })
  const leadMatches = leadQuery.trim()
    ? leads.filter((item) => `${item.name} ${item.phone}`.toLowerCase().includes(leadQuery.trim().toLowerCase())).slice(0, 8)
    : []
  const choosable = properties.filter((p) => p.status === 'available' || p.id === propertyId || p.status === 'reserved')

  const chooseProperty = (id: string) => {
    setPropertyId(id)
    const property = properties.find((p) => p.id === id)
    if (property) {
      if (!title.trim()) setTitle(property.title)
      if (!price.trim()) setPrice(String(property.priceAED))
      if (!deal && property.market === 'off-plan') changeType('off-plan')
    }
  }
  const changeType = (type: DealType) => {
    setDealType(type)
    if (!pctTouched) setPct(String(DEFAULT_COMMISSION_PCT[type]))
  }

  const save = async () => {
    if (!lead) return setError('Choose the client for this deal.')
    setSaving(true)
    const result = await saveDealAction({
      id: deal?.id,
      leadId: lead.id,
      propertyId: propertyId || null,
      title,
      dealType,
      stage,
      priceAED: priceValue,
      commissionPct: manages ? num(pct) : null,
      agentSharePct: manages ? num(share) : null,
      commissionReceivedAED: manages ? num(received) || 0 : null,
      agentId: manages && agentId ? agentId : null,
      paymentMethod: method || null,
      cashAmountAED: cash.trim() ? num(cash) : null,
      amlReportRef: amlRef,
      expectedCloseAt: closeDate ? isoFromDubai(closeDate, '12:00') : null,
      cancelReason,
      notes,
    })
    setSaving(false)
    if (!result.ok) return setError(result.error)
    const saved = { ...result.data, deal: { ...result.data.deal, leadName: result.data.deal.leadName || lead.name, propertyTitle: result.data.deal.propertyTitle || properties.find((p) => p.id === propertyId)?.title || '' } }
    setDeals((items) => (items.some((item) => item.id === saved.deal.id) ? items.map((item) => (item.id === saved.deal.id ? saved.deal : item)) : [saved.deal, ...items]))
    onDealSaved(saved)
    notify(deal ? 'Deal updated' : converting ? `${lead.name} converted to a deal` : `Deal created for ${lead.name}`)
    if (onSaved) onSaved(saved)
    else onClose()
  }

  const agents = members.filter((member) => member.active)

  return (
    <Dialog
      title={deal ? 'Edit deal' : converting && lead ? `Convert ${lead.name} to a deal` : 'New deal'}
      onClose={onClose}
      wide
      footer={
        <>
          {error && <ErrorText>{error}</ErrorText>}
          <button className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button className={btn.primary} disabled={saving} onClick={() => void save()}>
            {saving ? 'Saving…' : deal ? 'Save deal' : converting ? 'Convert to deal' : 'Create deal'}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="md:col-span-3">
          {converting && lead && (
            <p className="mb-2 rounded-lg bg-[var(--tone-green-bg)] px-3 py-2 text-xs !text-[var(--tone-green-fg)]">
              Creating the deal marks {lead.name} as Won. If the deal is later cancelled, the lead goes back to
              Negotiation.
            </p>
          )}
          {lead ? (
            <p className="text-sm">
              Client: <b>{lead.name}</b>
              {!fixedLead && !deal && (
                <button className="ml-2 text-xs underline" onClick={() => setLeadId('')}>
                  Change
                </button>
              )}
            </p>
          ) : (
            <Field label="Client">
              <input className={inputClass} value={leadQuery} onChange={(e) => setLeadQuery(e.target.value)} placeholder="Search a lead by name or phone" />
              {leadMatches.length > 0 && (
                <span className="mt-1 flex flex-col rounded-lg border border-[var(--ui-line)]">
                  {leadMatches.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      className="px-3 py-2 text-left text-sm font-normal hover:bg-[var(--ui-soft)]"
                      onClick={() => {
                        setLeadId(String(item.id))
                        setLeadQuery('')
                      }}
                    >
                      {item.name} <small className="!text-[var(--ui-muted)]">· {item.stage} · {item.phone}</small>
                    </button>
                  ))}
                </span>
              )}
            </Field>
          )}
        </div>
        <div className="md:col-span-3">
          <Field label="Property (optional)">
            <select className={inputClass} value={propertyId} onChange={(e) => chooseProperty(e.target.value)}>
              <option value="">Not from the inventory</option>
              {choosable.map((property) => (
                <option key={property.id} value={property.id}>
                  {property.title} · {property.area} · {formatMoney(property.priceAED)}
                  {property.status !== 'available' ? ` (${property.status})` : ''}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="md:col-span-2">
          <Field label="Deal title">
            <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Marina Vista T2 · Unit 1204" />
          </Field>
        </div>
        <Field label="Type">
          <select className={inputClass} value={dealType} onChange={(e) => changeType(e.target.value as DealType)}>
            {(Object.keys(DEAL_TYPE_LABELS) as DealType[]).map((item) => (
              <option key={item} value={item}>
                {DEAL_TYPE_LABELS[item]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={dealType === 'rental' ? 'Annual rent (AED)' : 'Price (AED)'}>
          <input className={inputClass} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label="Stage">
          <select className={inputClass} value={stage} onChange={(e) => setStage(e.target.value as DealStage)}>
            {(Object.keys(DEAL_STAGE_LABELS) as DealStage[]).map((item) => (
              <option key={item} value={item}>
                {DEAL_STAGE_LABELS[item]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Expected closing">
          <input className={inputClass} type="date" value={closeDate} onChange={(e) => setCloseDate(e.target.value)} />
        </Field>
        {stage === 'cancelled' && (
          <div className="md:col-span-3">
            <Field label="Why was it cancelled?">
              <input className={inputClass} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
            </Field>
          </div>
        )}

        {manages ? (
          <>
            <Field label="Commission (%)">
              <input
                className={inputClass}
                inputMode="decimal"
                value={pct}
                onChange={(e) => {
                  setPct(e.target.value)
                  setPctTouched(true)
                }}
              />
            </Field>
            <Field label="Agent share (%)">
              <input className={inputClass} inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} />
            </Field>
            <Field label="Commission received (AED)">
              <input className={inputClass} inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} />
            </Field>
            <Field label="Agent">
              <select className={inputClass} value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                <option value="">{deal ? deal.agentName : 'The lead’s agent'}</option>
                {agents.map((member) => (
                  <option key={member.id} value={String(member.id)}>
                    {member.name}
                  </option>
                ))}
              </select>
            </Field>
          </>
        ) : (
          <p className="text-xs !text-[var(--ui-muted)] md:col-span-3">
            Commission {deal ? `${deal.commissionPct}%` : `${DEFAULT_COMMISSION_PCT[dealType]}% (standard)`}; your manager sets the terms.
          </p>
        )}
        {commissionPreview > 0 && (
          <p className="text-xs md:col-span-3">
            Commission: <b>{aed(commissionPreview)}</b>
            {manages && num(share) > 0 ? ` · agent ${aed((commissionPreview * num(share)) / 100)}` : ''}
          </p>
        )}

        <Field label="Payment method">
          <select className={inputClass} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod | '')}>
            <option value="">Not known yet</option>
            {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((item) => (
              <option key={item} value={item}>
                {PAYMENT_METHOD_LABELS[item]}
              </option>
            ))}
          </select>
        </Field>
        {(method === 'cash' || method === 'mixed') && (
          <Field label="Cash part (AED)">
            <input className={inputClass} inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} placeholder={method === 'cash' ? 'Whole price' : ''} />
          </Field>
        )}
        {flagged && (
          <div className="md:col-span-3">
            <p className="mb-2 rounded-lg border border-[var(--tone-amber-line)] bg-[var(--tone-amber-bg)] px-3 py-2 text-xs !text-[var(--tone-amber-fg)]">
              Cash of AED {AML_CASH_THRESHOLD_AED.toLocaleString('en-US')} or more, or virtual assets: a goAML Real Estate
              Activity Report may be required. Record its reference once filed.
            </p>
            <Field label="goAML report reference">
              <input className={inputClass} value={amlRef} onChange={(e) => setAmlRef(e.target.value)} />
            </Field>
          </div>
        )}
        <div className="md:col-span-3">
          <Field label="Notes">
            <textarea className={`${inputClass} min-h-20`} dir="auto" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
      </div>
    </Dialog>
  )
}

/** Deals card on a lead: list and "Create deal". */
export function LeadDeals(props: DealsShared & { lead: Lead }) {
  const { lead, deals } = props
  const mine = deals.filter((deal) => deal.leadId === String(lead.id))
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<DealItem | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const open = mine.find((deal) => deal.id === openId) ?? null
  return (
    <div className="ui-scope flex flex-col gap-2">
      {mine.length === 0 && (
        <p className="text-xs !text-[var(--ui-muted)]">No deal yet. Use “Convert to deal” when the client commits.</p>
      )}
      {mine.map((deal) => (
        <DealRow key={deal.id} deal={deal} onOpen={() => setOpenId(deal.id)} />
      ))}
      {mine.length > 0 && (
        <button className={`${btn.small} self-start`} onClick={() => setCreating(true)}>
          + Add another deal
        </button>
      )}
      {creating && (
        <DealForm {...props} deal={null} lead={lead} onClose={() => setCreating(false)} onSaved={(saved) => {
          setCreating(false)
          setOpenId(saved.deal.id)
        }} />
      )}
      {open && (
        <DealDetail
          {...props}
          deal={open}
          onClose={() => setOpenId(null)}
          onOpenLead={() => setOpenId(null)}
          onEdit={() => {
            setEditing(open)
            setOpenId(null)
          }}
        />
      )}
      {editing && <DealForm {...props} deal={editing} lead={lead} onClose={() => setEditing(null)} />}
    </div>
  )
}

/**
 * "Convert to deal" for a lead that is still open: opens the deal form for that
 * client, and saving wins the lead. The new deal opens straight after, so payments
 * can be added. Stays mounted once the lead is Won (only the button goes away).
 */
export function ConvertToDeal(
  props: DealsShared & { lead: Lead; className: string; wrapperClassName: string; hint: React.ReactNode },
) {
  const { lead, className, wrapperClassName, hint, ...shared } = props
  const [open, setOpen] = useState(false)
  const [shownId, setShownId] = useState<string | null>(null)
  const [editing, setEditing] = useState<DealItem | null>(null)
  const shown = shared.deals.find((deal) => deal.id === shownId) ?? null
  const canConvert = lead.stage !== 'Won' && lead.stage !== 'Lost'
  return (
    <>
      {canConvert && (
        <div className={wrapperClassName}>
          <GalaxyButton className={className} onClick={() => setOpen(true)}>
            Convert to deal
          </GalaxyButton>
          {hint}
        </div>
      )}
      {open && (
        <DealForm
          {...shared}
          deal={null}
          lead={lead}
          converting
          onClose={() => setOpen(false)}
          onSaved={(saved) => {
            setOpen(false)
            setShownId(saved.deal.id)
          }}
        />
      )}
      {shown && (
        <DealDetail
          {...shared}
          deal={shown}
          onClose={() => setShownId(null)}
          onOpenLead={() => setShownId(null)}
          onEdit={() => {
            setEditing(shown)
            setShownId(null)
          }}
        />
      )}
      {editing && <DealForm {...shared} deal={editing} lead={lead} onClose={() => setEditing(null)} />}
    </>
  )
}
