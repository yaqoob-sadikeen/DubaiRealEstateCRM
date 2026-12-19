// The accountant's export (Deals → Export for accountant): one Excel file for a
// month or a year with the deals closed, commission still due, payouts to agents
// and what is owed to them. Pure, so the server and the demo logins share it.

import type { DealItem } from '@/lib/crm-types'
import { agentCommission, agentOwed, agentPaid, agentPayable, payoutsByAgent } from '@/lib/deals'
import { DUBAI_TZ, dubaiDayKey } from '@/lib/dubai-time'
import { toBase64, xlsxFile, type Sheet } from '@/lib/xlsx'

export type ExportPeriod = { value: string; kind: 'month' | 'year'; label: string; from: string; to: string }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** "2026-12" (a month) or "2026" (a whole year), Dubai dates; null when invalid. */
export function parsePeriod(value: unknown): ExportPeriod | null {
  if (typeof value !== 'string') return null
  const month = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value)
  if (month) {
    const [y, m] = [Number(month[1]), Number(month[2])]
    if (y < 2000 || y > 2100) return null
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
    return { value, kind: 'month', label: `${MONTHS[m - 1]} ${y}`, from: `${value}-01`, to: `${value}-${String(last).padStart(2, '0')}` }
  }
  const year = /^(\d{4})$/.exec(value)
  if (year) {
    const y = Number(year[1])
    if (y < 2000 || y > 2100) return null
    return { value, kind: 'year', label: String(y), from: `${y}-01-01`, to: `${y}-12-31` }
  }
  return null
}

/** The months and years to offer, newest first: the last 24 months and the last 5 years. */
export function periodOptions(now = new Date()) {
  const [y, m] = dubaiDayKey(now).split('-').map(Number)
  const months = Array.from({ length: 24 }, (_, i) => {
    const date = new Date(Date.UTC(y, m - 1 - i, 1))
    const value = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
    return { value, label: parsePeriod(value)!.label }
  })
  const years = Array.from({ length: 5 }, (_, i) => ({ value: String(y - i), label: `Whole year ${y - i}` }))
  return { months, years }
}

const inPeriod = (iso: string | null, period: ExportPeriod) => {
  if (!iso) return false
  const day = dubaiDayKey(new Date(iso))
  return day >= period.from && day <= period.to
}
const dayOf = (iso: string | null) => (iso ? dubaiDayKey(new Date(iso)) : null)
const round2 = (value: number) => Math.round(value * 100) / 100
const sum = (values: number[]) => round2(values.reduce((total, value) => total + value, 0))

const TYPE_LABELS: Record<DealItem['dealType'], string> = { 'off-plan': 'Off-plan', secondary: 'Secondary', rental: 'Rental' }
const STAGE_LABELS: Record<DealItem['stage'], string> = {
  reserved: 'Reserved',
  contract: 'Contract',
  transfer: 'Transfer',
  completed: 'Completed',
  cancelled: 'Cancelled',
}
const METHOD_LABELS: Record<string, string> = {
  'bank-transfer': 'Bank transfer',
  mortgage: 'Mortgage',
  cheque: 'Cheque',
  cash: 'Cash',
  'virtual-assets': 'Virtual assets',
  mixed: 'Mixed',
}

/** e.g. "19 Dec 2026, 19:49 Dubai time": a fixed date, because the file is passed on. */
const preparedAt = (now: Date) =>
  `${new Intl.DateTimeFormat('en-GB', {
    timeZone: DUBAI_TZ,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now)} Dubai time`

export type ExportMeta = { preparedBy: string; covers: string; now?: Date }

/** The workbook's sheets for this period. */
export function accountingSheets(deals: DealItem[], period: ExportPeriod, meta: ExportMeta): Sheet[] {
  const now = meta.now ?? new Date()
  const closed = deals
    .filter((deal) => deal.stage === 'completed' && inPeriod(deal.closedAt, period))
    .sort((a, b) => (a.closedAt ?? '').localeCompare(b.closedAt ?? ''))
  const due = deals
    .filter((deal) => deal.stage !== 'cancelled' && deal.commissionAED - deal.commissionReceivedAED > 0.005)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const payouts = deals
    .flatMap((deal) => deal.payouts.filter((payout) => inPeriod(payout.paidAt, period)).map((payout) => ({ deal, payout })))
    .sort((a, b) => a.payout.paidAt.localeCompare(b.payout.paidAt))
  const owedRows = payoutsByAgent(deals).filter((row) => row.owed > 0 || row.paid > 0)
  const owedByDeal = deals.filter((deal) => agentOwed(deal) > 0)

  const closedValue = sum(closed.map((deal) => deal.priceAED))
  const closedCommission = sum(closed.map((deal) => deal.commissionAED))
  const closedReceived = sum(closed.map((deal) => deal.commissionReceivedAED))
  const payoutTotal = sum(payouts.map(({ payout }) => payout.amountAED))
  const dueTotal = sum(due.map((deal) => deal.commissionAED - deal.commissionReceivedAED))
  const owedTotal = sum(owedRows.map((row) => row.owed))

  return [
    {
      name: 'Summary',
      columns: [
        { header: 'Item', width: 46 },
        { header: 'AED', kind: 'money', width: 18 },
        { header: 'Count', kind: 'number', width: 10 },
      ],
      rows: [
        ['Period', period.label, null],
        ['Prepared', preparedAt(now), null],
        ['Prepared by', meta.preparedBy, null],
        ['Covers', meta.covers, null],
        [null, null, null],
        ['Deals closed in the period (sale price or annual rent)', closedValue, closed.length],
        ['Commission on deals closed in the period', closedCommission, null],
        ['  of which received so far', closedReceived, null],
        ['Paid to agents in the period', payoutTotal, payouts.length],
        [null, null, null],
        [`Commission still to receive, all live deals (as of ${dubaiDayKey(now)})`, dueTotal, due.length],
        [`Owed to agents, commission received but not paid (as of ${dubaiDayKey(now)})`, owedTotal, owedRows.filter((row) => row.owed > 0).length],
        [null, null, null],
        ['Amounts are as recorded in the CRM, in AED, before VAT. Dates are Dubai time.', null, null],
      ],
    },
    {
      name: 'Deals closed',
      columns: [
        { header: 'Closed on', kind: 'date', width: 13 },
        { header: 'Deal', width: 34 },
        { header: 'Type', width: 11 },
        { header: 'Client', width: 24 },
        { header: 'Agent', width: 20 },
        { header: 'Price (AED)', kind: 'money', width: 16 },
        { header: 'Commission %', kind: 'percent', width: 13 },
        { header: 'Commission (AED)', kind: 'money', width: 17 },
        { header: 'Received (AED)', kind: 'money', width: 16 },
        { header: 'Still to receive (AED)', kind: 'money', width: 19 },
        { header: 'Agent share %', kind: 'percent', width: 13 },
        { header: 'Agent share (AED)', kind: 'money', width: 17 },
        { header: 'Paid to agent (AED)', kind: 'money', width: 18 },
        { header: 'Payment method', width: 15 },
        { header: 'goAML report', width: 16 },
      ],
      rows: closed.map((deal) => [
        dayOf(deal.closedAt),
        deal.title,
        TYPE_LABELS[deal.dealType],
        deal.leadName,
        deal.agentName,
        deal.priceAED,
        deal.commissionPct,
        deal.commissionAED,
        deal.commissionReceivedAED,
        round2(Math.max(0, deal.commissionAED - deal.commissionReceivedAED)),
        deal.agentSharePct,
        agentCommission(deal),
        agentPaid(deal),
        deal.paymentMethod ? (METHOD_LABELS[deal.paymentMethod] ?? deal.paymentMethod) : null,
        deal.amlReportRef || null,
      ]),
      totals: closed.length
        ? [
            'Total',
            null,
            null,
            null,
            null,
            closedValue,
            null,
            closedCommission,
            closedReceived,
            sum(closed.map((deal) => Math.max(0, deal.commissionAED - deal.commissionReceivedAED))),
            null,
            sum(closed.map(agentCommission)),
            sum(closed.map(agentPaid)),
            null,
            null,
          ]
        : undefined,
    },
    {
      name: 'Commission to receive',
      columns: [
        { header: 'Deal', width: 34 },
        { header: 'Client', width: 24 },
        { header: 'Agent', width: 20 },
        { header: 'Stage', width: 12 },
        { header: 'Expected close', kind: 'date', width: 15 },
        { header: 'Closed on', kind: 'date', width: 13 },
        { header: 'Commission (AED)', kind: 'money', width: 17 },
        { header: 'Received (AED)', kind: 'money', width: 16 },
        { header: 'Still to receive (AED)', kind: 'money', width: 19 },
      ],
      rows: due.map((deal) => [
        deal.title,
        deal.leadName,
        deal.agentName,
        STAGE_LABELS[deal.stage],
        dayOf(deal.expectedCloseAt),
        dayOf(deal.closedAt),
        deal.commissionAED,
        deal.commissionReceivedAED,
        round2(deal.commissionAED - deal.commissionReceivedAED),
      ]),
      totals: due.length
        ? ['Total', null, null, null, null, null, sum(due.map((d) => d.commissionAED)), sum(due.map((d) => d.commissionReceivedAED)), dueTotal]
        : undefined,
    },
    {
      name: 'Agent payouts',
      columns: [
        { header: 'Paid on', kind: 'date', width: 13 },
        { header: 'Agent', width: 20 },
        { header: 'Deal', width: 34 },
        { header: 'Client', width: 24 },
        { header: 'Amount (AED)', kind: 'money', width: 16 },
        { header: 'Reference', width: 18 },
        { header: 'Recorded by', width: 20 },
      ],
      rows: payouts.map(({ deal, payout }) => [
        dayOf(payout.paidAt),
        deal.agentName,
        deal.title,
        deal.leadName,
        payout.amountAED,
        payout.reference || null,
        payout.recordedBy || null,
      ]),
      totals: payouts.length ? ['Total', null, null, null, payoutTotal, null, null] : undefined,
    },
    {
      name: 'Owed to agents',
      columns: [
        { header: 'Agent', width: 22 },
        { header: 'Deal', width: 34 },
        { header: 'Client', width: 24 },
        { header: 'Share of commission received (AED)', kind: 'money', width: 22 },
        { header: 'Paid (AED)', kind: 'money', width: 15 },
        { header: 'Owed (AED)', kind: 'money', width: 15 },
      ],
      rows: owedByDeal
        .sort((a, b) => a.agentName.localeCompare(b.agentName) || a.createdAt.localeCompare(b.createdAt))
        .map((deal) => [deal.agentName, deal.title, deal.leadName, agentPayable(deal), agentPaid(deal), agentOwed(deal)]),
      totals: owedByDeal.length
        ? ['Total', null, null, sum(owedByDeal.map(agentPayable)), sum(owedByDeal.map(agentPaid)), sum(owedByDeal.map(agentOwed))]
        : undefined,
    },
  ]
}

export type AccountingFile = { filename: string; base64: string; deals: number; payouts: number }

/** The finished .xlsx (base64, so a Server Action can return it). */
export function accountingFile(deals: DealItem[], period: ExportPeriod, meta: ExportMeta): AccountingFile {
  const sheets = accountingSheets(deals, period, meta)
  return {
    filename: `svish-accounts-${period.value}.xlsx`,
    base64: toBase64(xlsxFile(sheets, meta.now)),
    deals: sheets[1].rows.length,
    payouts: sheets[3].rows.length,
  }
}
