// Deal and commission rules shared by the server actions and the screens.

import type { DealItem, DealStage, DealType, PaymentMethod } from '@/lib/crm-types'

/** Usual Dubai brokerage commission, in percent of the price (or of the annual rent). */
export const DEFAULT_COMMISSION_PCT: Record<DealType, number> = {
  'off-plan': 5,
  secondary: 2,
  rental: 5,
}

/** The agent's share of the company commission unless a manager sets another. */
export const DEFAULT_AGENT_SHARE_PCT = 50

/** The order deals move through; cancelled sits outside it. */
export const DEAL_FLOW: DealStage[] = ['reserved', 'contract', 'transfer', 'completed']

export const isOpenDeal = (deal: Pick<DealItem, 'stage'>) => deal.stage !== 'completed' && deal.stage !== 'cancelled'

const round2 = (value: number) => Math.round(value * 100) / 100

/** Company commission for a price and rate, rounded to fils. */
export const commissionFor = (priceAED: number, commissionPct: number) => round2((priceAED * commissionPct) / 100)

/** The agent's part of a deal's commission. */
export const agentCommission = (deal: Pick<DealItem, 'commissionAED' | 'agentSharePct'>) =>
  round2((deal.commissionAED * deal.agentSharePct) / 100)

/**
 * UAE rule for real estate brokers (as of 2026): sales paid fully or partly in
 * cash of AED 55,000 or more, or with virtual assets, need a Real Estate
 * Activity Report (REAR) on goAML. Rentals are not covered. Compliance officers
 * should confirm the current rules; the CRM only flags and records the report.
 */
export const AML_CASH_THRESHOLD_AED = 55_000

export function amlReportNeeded(deal: {
  dealType: DealType
  priceAED: number
  paymentMethod: PaymentMethod | null
  cashAmountAED: number | null
  stage?: DealStage
}) {
  if (deal.dealType === 'rental' || deal.stage === 'cancelled') return false
  if (deal.paymentMethod === 'virtual-assets') return true
  if (deal.paymentMethod === 'cash') return (deal.cashAmountAED ?? deal.priceAED) >= AML_CASH_THRESHOLD_AED
  if (deal.paymentMethod === 'mixed') return (deal.cashAmountAED ?? 0) >= AML_CASH_THRESHOLD_AED
  return false
}

/** A flagged deal whose report reference hasn't been recorded yet. */
export const amlReportMissing = (deal: DealItem) => amlReportNeeded(deal) && !deal.amlReportRef

export type CommissionSummary = {
  openDeals: number
  openValue: number
  /** Commission expected from open deals. */
  pipelineCommission: number
  completedDeals: number
  /** Commission on deals completed in the period. */
  earnedCommission: number
  receivedCommission: number
  /** Earned but not yet received. */
  outstandingCommission: number
}

const inPeriod = (iso: string | null, from: Date | null, to: Date | null = null) =>
  (!from || (iso !== null && new Date(iso) >= from)) && (!to || (iso !== null && new Date(iso) < to))

/** Totals for the deals shown (completed ones counted when closed on or after `from`, and before `to` if given). */
export function commissionSummary(deals: DealItem[], from: Date | null = null, to: Date | null = null): CommissionSummary {
  const open = deals.filter(isOpenDeal)
  const completed = deals.filter((deal) => deal.stage === 'completed' && inPeriod(deal.closedAt, from, to))
  const earned = completed.reduce((sum, deal) => sum + deal.commissionAED, 0)
  const received = completed.reduce((sum, deal) => sum + deal.commissionReceivedAED, 0)
  return {
    openDeals: open.length,
    openValue: open.reduce((sum, deal) => sum + deal.priceAED, 0),
    pipelineCommission: round2(open.reduce((sum, deal) => sum + deal.commissionAED, 0)),
    completedDeals: completed.length,
    earnedCommission: round2(earned),
    receivedCommission: round2(received),
    outstandingCommission: round2(Math.max(0, earned - received)),
  }
}

export type AgentCommissionRow = {
  agentId: string
  agentName: string
  openDeals: number
  completedDeals: number
  /** Company commission on completed deals. */
  companyCommission: number
  /** The agent's share of it. */
  agentCommission: number
  /** The agent's share of commission not yet received from the client/developer. */
  agentPending: number
}

/** Commission statement per agent, highest earner first. */
export function commissionByAgent(deals: DealItem[], from: Date | null = null): AgentCommissionRow[] {
  const rows = new Map<string, AgentCommissionRow>()
  for (const deal of deals) {
    if (deal.stage === 'cancelled') continue
    const row =
      rows.get(deal.agentId) ??
      ({
        agentId: deal.agentId,
        agentName: deal.agentName,
        openDeals: 0,
        completedDeals: 0,
        companyCommission: 0,
        agentCommission: 0,
        agentPending: 0,
      } satisfies AgentCommissionRow)
    if (isOpenDeal(deal)) row.openDeals++
    else if (inPeriod(deal.closedAt, from)) {
      row.completedDeals++
      row.companyCommission = round2(row.companyCommission + deal.commissionAED)
      const share = agentCommission(deal)
      row.agentCommission = round2(row.agentCommission + share)
      // Agents are usually paid once the company has received its commission.
      const unpaidPart = deal.commissionAED > 0 ? Math.max(0, 1 - deal.commissionReceivedAED / deal.commissionAED) : 0
      row.agentPending = round2(row.agentPending + share * unpaidPart)
    }
    rows.set(deal.agentId, row)
  }
  return [...rows.values()].sort((a, b) => b.agentCommission - a.agentCommission || b.openDeals - a.openDeals)
}

/** Client payments in a deal that are past due and not received. */
export const overduePayments = (deal: DealItem, now = new Date()) =>
  deal.payments.filter((payment) => payment.status === 'pending' && payment.dueAt && new Date(payment.dueAt) < now)

// --- Agent payouts ---------------------------------------------------------
// The agent is paid their share of the commission the company has received;
// it can be paid in parts. A payout may run ahead of what was received (an
// advance), but never past the agent's full share of the deal.

const dubaiMonth = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit' }).format(new Date(iso))

/** Paid to the agent so far on this deal. */
export const agentPaid = (deal: Pick<DealItem, 'payouts'>) => round2(deal.payouts.reduce((sum, payout) => sum + payout.amountAED, 0))

/** The agent's share of the commission received so far (nothing on a cancelled deal). */
export const agentPayable = (deal: Pick<DealItem, 'stage' | 'commissionReceivedAED' | 'agentSharePct'>) =>
  deal.stage === 'cancelled' ? 0 : round2((deal.commissionReceivedAED * deal.agentSharePct) / 100)

/** Payable now and not yet paid. */
export const agentOwed = (deal: DealItem) => round2(Math.max(0, agentPayable(deal) - agentPaid(deal)))

/** The most a new payout on this deal may be: the rest of the agent's full share. */
export const payoutLimit = (deal: DealItem) =>
  deal.stage === 'cancelled' ? 0 : round2(Math.max(0, agentCommission(deal) - agentPaid(deal)))

export type PayoutRow = {
  agentId: string
  agentName: string
  /** Share of commission received, across their deals. */
  payable: number
  paid: number
  owed: number
  lastPaidAt: string | null
}

/** Per agent: payable, paid and owed, most owed first. */
export function payoutsByAgent(deals: DealItem[]): PayoutRow[] {
  const rows = new Map<string, PayoutRow>()
  for (const deal of deals) {
    const payable = agentPayable(deal)
    const paid = agentPaid(deal)
    if (payable === 0 && paid === 0) continue
    const row = rows.get(deal.agentId) ?? { agentId: deal.agentId, agentName: deal.agentName, payable: 0, paid: 0, owed: 0, lastPaidAt: null }
    row.payable = round2(row.payable + payable)
    row.paid = round2(row.paid + paid)
    row.owed = round2(row.owed + agentOwed(deal))
    for (const payout of deal.payouts) if (!row.lastPaidAt || payout.paidAt > row.lastPaidAt) row.lastPaidAt = payout.paidAt
    rows.set(deal.agentId, row)
  }
  return [...rows.values()].sort((a, b) => b.owed - a.owed || a.agentName.localeCompare(b.agentName))
}

export type PayoutStatement = {
  agentId: string
  agentName: string
  /** YYYY-MM, Dubai time. */
  month: string
  paid: Array<{ dealId: string; dealTitle: string; client: string; paidAt: string; amountAED: number; reference: string }>
  paidTotal: number
  /** Deals with commission received but not yet paid to the agent (as of now). */
  owed: Array<{ dealId: string; dealTitle: string; client: string; payable: number; paid: number; owed: number }>
  owedTotal: number
}

/** One agent's monthly statement: what was paid in the month, and what is still owed. */
export function payoutStatement(deals: DealItem[], agentId: string, month: string): PayoutStatement {
  const mine = deals.filter((deal) => deal.agentId === agentId)
  const paid = mine
    .flatMap((deal) =>
      deal.payouts
        .filter((payout) => dubaiMonth(payout.paidAt) === month)
        .map((payout) => ({
          dealId: deal.id,
          dealTitle: deal.title,
          client: deal.leadName,
          paidAt: payout.paidAt,
          amountAED: payout.amountAED,
          reference: payout.reference,
        })),
    )
    .sort((a, b) => a.paidAt.localeCompare(b.paidAt))
  const owed = mine
    .filter((deal) => agentOwed(deal) > 0)
    .map((deal) => ({
      dealId: deal.id,
      dealTitle: deal.title,
      client: deal.leadName,
      payable: agentPayable(deal),
      paid: agentPaid(deal),
      owed: agentOwed(deal),
    }))
  return {
    agentId,
    agentName: mine[0]?.agentName ?? '',
    month,
    paid,
    paidTotal: round2(paid.reduce((sum, row) => sum + row.amountAED, 0)),
    owed,
    owedTotal: round2(owed.reduce((sum, row) => sum + row.owed, 0)),
  }
}
