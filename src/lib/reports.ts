// Report figures computed from the leads, viewings and deals a person may see.
// Pure functions: the same numbers on desktop, mobile and in the tests.

import type { Lead, Stage } from '@/data/mockData'
import type { DealItem, ViewingItem } from '@/lib/crm-types'
import { addDaysToKey, dubaiDayKey, dubaiDayStart } from '@/lib/dubai-time'

export type ReportPeriod = 'month' | '30d' | 'quarter' | 'year' | 'all' | 'custom'

export const PERIOD_LABELS: Record<ReportPeriod, string> = {
  month: 'This month',
  '30d': 'Last 30 days',
  quarter: 'This quarter',
  year: 'This year',
  all: 'All time',
  custom: 'Custom dates',
}

/** Start of the period in Dubai time, or null for all time (and for custom dates: use periodRange). */
export function periodStart(period: ReportPeriod, now: Date = new Date()): Date | null {
  const today = dubaiDayKey(now)
  const [year, month] = today.split('-').map(Number)
  const pad = (n: number) => String(n).padStart(2, '0')
  if (period === 'month') return dubaiDayStart(`${year}-${pad(month)}-01`)
  if (period === '30d') return dubaiDayStart(addDaysToKey(today, -29))
  if (period === 'quarter') return dubaiDayStart(`${year}-${pad(Math.floor((month - 1) / 3) * 3 + 1)}-01`)
  if (period === 'year') return dubaiDayStart(`${year}-01-01`)
  return null
}

/** A report's dates: from (inclusive) to (exclusive); null = no start (all time) / up to now. */
export type ReportRange = { from: Date | null; to: Date | null }
/** Custom dates as Dubai day keys, both days included. */
export type CustomDates = { fromKey: string; toKey: string }

const pad2 = (n: number) => String(n).padStart(2, '0')

/** The dates a period covers. Custom dates run from the start of the first day to the end of the last. */
export function periodRange(period: ReportPeriod, now: Date = new Date(), custom?: CustomDates | null): ReportRange {
  if (period === 'custom') {
    if (!custom) return { from: null, to: null }
    return { from: dubaiDayStart(custom.fromKey), to: dubaiDayStart(addDaysToKey(custom.toKey, 1)) }
  }
  return { from: periodStart(period, now), to: null }
}

/** A problem with custom dates, or '' when they are fine. */
export function customDatesError(custom: CustomDates, now: Date = new Date()) {
  const key = /^\d{4}-\d{2}-\d{2}$/
  if (!key.test(custom.fromKey) || !key.test(custom.toKey)) return 'Choose both dates.'
  if (custom.fromKey > custom.toKey) return 'The first date must be on or before the last.'
  if (custom.fromKey > dubaiDayKey(now)) return 'Choose dates up to today.'
  return ''
}

/**
 * The period to compare with: the same days of the previous month, quarter or year
 * ("1–20 Dec" against "1–20 Nov"), or for the last 30 days and custom dates the
 * same length of time just before. Null for all time.
 */
export function previousRange(period: ReportPeriod, range: ReportRange, now: Date = new Date()): ReportRange | null {
  if (!range.from) return null
  const end = range.to ?? now
  const length = end.getTime() - range.from.getTime()
  if (length <= 0) return null
  const months = period === 'month' ? 1 : period === 'quarter' ? 3 : period === 'year' ? 12 : 0
  let from: Date
  if (months) {
    const [y, m] = dubaiDayKey(range.from).split('-').map(Number)
    const start = new Date(Date.UTC(y, m - 1 - months, 1))
    from = dubaiDayStart(`${start.getUTCFullYear()}-${pad2(start.getUTCMonth() + 1)}-01`)
  } else {
    from = new Date(range.from.getTime() - length)
  }
  return { from, to: new Date(Math.min(from.getTime() + length, range.from.getTime())) }
}

/** "1 – 20 Dec 2026", "11 Nov – 10 Dec 2026" or "28 Dec 2025 – 3 Jan 2026" (the last day shown is the day before `to`). */
export function rangeLabel(range: ReportRange, now: Date = new Date()) {
  if (!range.from) return 'All time'
  const first = dubaiDayKey(range.from)
  const last = dubaiDayKey(new Date((range.to ?? now).getTime() - 1))
  const fmt = (key: string, parts: Intl.DateTimeFormatOptions) => {
    const [y, m, d] = key.split('-').map(Number)
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...parts }).format(new Date(Date.UTC(y, m - 1, d)))
  }
  if (first === last) return fmt(first, { day: 'numeric', month: 'short', year: 'numeric' })
  const sameYear = first.slice(0, 4) === last.slice(0, 4)
  const sameMonth = sameYear && first.slice(0, 7) === last.slice(0, 7)
  const start = fmt(first, sameMonth ? { day: 'numeric' } : sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })
  return `${start} – ${fmt(last, { day: 'numeric', month: 'short', year: 'numeric' })}`
}

/** Within the range (anything dated counts for all time; undated items only for all time). */
export const inRange = (iso: string | null | undefined, range: ReportRange) => {
  if (!range.from && !range.to) return true
  if (!iso) return false
  const at = new Date(iso)
  return (!range.from || at >= range.from) && (!range.to || at < range.to)
}

const since = (iso: string | null | undefined, from: Date | null, to: Date | null = null) => inRange(iso, { from, to })

/** Leads created in the period (leads without a date count only for "all time"). */
export const leadsInPeriod = (leads: Lead[], from: Date | null, to: Date | null = null) =>
  leads.filter((lead) => since(lead.createdAtISO, from, to))

export type Change = {
  /** "▲ 18%", "▼ 3", "No change", "▲ from 0" */
  text: string
  /** The same in words, for screen readers: "up 18%". */
  words: string
  direction: 'up' | 'down' | 'same'
  /** Whether the change is good news (lower is better for response times); null when unchanged. */
  good: boolean | null
}

/** How a figure moved against the previous period, or null when there is nothing to compare. */
export function compareFigures(current: number | null, previous: number | null, lowerIsBetter = false): Change | null {
  if (current === null || previous === null) return null
  if (current === previous) return { text: 'No change', words: 'no change', direction: 'same', good: null }
  const direction = current > previous ? 'up' : 'down'
  const arrow = direction === 'up' ? '▲' : '▼'
  const good = (direction === 'up') !== lowerIsBetter
  if (previous === 0) return { text: `${arrow} from 0`, words: `${direction} from 0`, direction, good }
  const pct = Math.round((Math.abs(current - previous) / Math.abs(previous)) * 100)
  return { text: `${arrow} ${pct}%`, words: `${direction} ${pct}%`, direction, good }
}

const FLOW: Stage[] = ['New', 'Contacted', 'Qualified', 'Viewing', 'Negotiation', 'Won']
const reached = (lead: Lead, stage: Stage) => lead.stage !== 'Lost' && FLOW.indexOf(lead.stage) >= FLOW.indexOf(stage)

export type FunnelStep = { stage: Stage; count: number; pct: number }

/** How many leads got at least as far as each stage (lost leads count only in the first step). */
export function funnel(leads: Lead[]): FunnelStep[] {
  const total = leads.length
  return FLOW.map((stage, index) => {
    const count = index === 0 ? total : leads.filter((lead) => reached(lead, stage)).length
    return { stage, count, pct: total ? Math.round((count / total) * 100) : 0 }
  })
}

export type SourceRow = {
  source: string
  leads: number
  qualified: number
  withViewing: number
  won: number
  conversionPct: number
  commissionAED: number
}

const completedCommission = (deals: DealItem[], leadIds: Set<string>) =>
  deals
    .filter((deal) => deal.stage === 'completed' && leadIds.has(deal.leadId))
    .reduce((sum, deal) => sum + deal.commissionAED, 0)

/** Which lead sources bring business: leads, progress and commission per source. */
export function sourcePerformance(leads: Lead[], viewings: ViewingItem[], deals: DealItem[]): SourceRow[] {
  const viewed = new Set(viewings.filter((v) => v.status !== 'cancelled').map((v) => v.leadId))
  const bySource = new Map<string, Lead[]>()
  for (const lead of leads) bySource.set(lead.source, [...(bySource.get(lead.source) ?? []), lead])
  return [...bySource.entries()]
    .map(([source, list]) => {
      const ids = new Set(list.map((lead) => String(lead.id)))
      const won = list.filter((lead) => lead.stage === 'Won').length
      return {
        source,
        leads: list.length,
        qualified: list.filter((lead) => reached(lead, 'Qualified')).length,
        withViewing: list.filter((lead) => viewed.has(String(lead.id))).length,
        won,
        conversionPct: list.length ? Math.round((won / list.length) * 1000) / 10 : 0,
        commissionAED: completedCommission(deals, ids),
      }
    })
    .sort((a, b) => b.leads - a.leads || a.source.localeCompare(b.source))
}

/** Minutes from a lead arriving to its first call, WhatsApp, email, meeting or viewing. */
export const responseMinutes = (lead: Lead) => {
  if (!lead.createdAtISO || !lead.firstContactISO) return null
  return Math.max(0, Math.round((new Date(lead.firstContactISO).getTime() - new Date(lead.createdAtISO).getTime()) / 60000))
}

const median = (values: number[]) => {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2)
}

export type ResponseStats = {
  contacted: number
  notContacted: number
  medianMinutes: number | null
  within15Pct: number
  within60Pct: number
  within24hPct: number
}

/** Speed to lead: the single biggest factor in converting portal enquiries. */
export function responseStats(leads: Lead[]): ResponseStats {
  const times = leads.map(responseMinutes).filter((value): value is number => value !== null)
  const share = (limit: number) => (times.length ? Math.round((times.filter((t) => t <= limit).length / times.length) * 100) : 0)
  return {
    contacted: times.length,
    notContacted: leads.length - times.length,
    medianMinutes: median(times),
    within15Pct: share(15),
    within60Pct: share(60),
    within24hPct: share(24 * 60),
  }
}

export type AgentRow = {
  agentId: string
  agentName: string
  leads: number
  contactedPct: number
  medianResponseMinutes: number | null
  viewingsDone: number
  won: number
  commissionAED: number
}

/** Per-agent activity and results for the period. */
export function agentPerformance(
  leads: Lead[],
  viewings: ViewingItem[],
  deals: DealItem[],
  from: Date | null,
  to: Date | null = null,
): AgentRow[] {
  const rows = new Map<string, AgentRow & { times: number[] }>()
  const row = (agentId: string, agentName: string) => {
    let current = rows.get(agentId)
    if (!current) {
      current = { agentId, agentName, leads: 0, contactedPct: 0, medianResponseMinutes: null, viewingsDone: 0, won: 0, commissionAED: 0, times: [] }
      rows.set(agentId, current)
    }
    return current
  }
  for (const lead of leads) {
    if (!lead.agentId) continue
    const current = row(String(lead.agentId), lead.agent)
    current.leads++
    if (lead.stage === 'Won') current.won++
    const minutes = responseMinutes(lead)
    if (minutes !== null) current.times.push(minutes)
  }
  for (const viewing of viewings) {
    if (viewing.status === 'completed' && viewing.agentId && since(viewing.scheduledAt, from, to)) {
      row(viewing.agentId, viewing.agentName).viewingsDone++
    }
  }
  for (const deal of deals) {
    if (deal.stage === 'completed' && since(deal.closedAt, from, to)) row(deal.agentId, deal.agentName).commissionAED += deal.commissionAED
  }
  return [...rows.values()]
    .map(({ times, ...current }) => ({
      ...current,
      contactedPct: current.leads ? Math.round((times.length / current.leads) * 100) : 0,
      medianResponseMinutes: median(times),
      commissionAED: Math.round(current.commissionAED * 100) / 100,
    }))
    .sort((a, b) => b.commissionAED - a.commissionAED || b.won - a.won || b.leads - a.leads)
}

/** Why leads were lost, most common first. */
export function lostReasons(leads: Lead[]) {
  const counts = new Map<string, number>()
  for (const lead of leads) {
    if (lead.stage !== 'Lost') continue
    const reason = lead.lostReason?.trim() || 'No reason given'
    counts.set(reason, (counts.get(reason) ?? 0) + 1)
  }
  return [...counts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count)
}

/** "8 min", "2 h 5 min", "3 days". */
export function formatMinutes(minutes: number | null) {
  if (minutes === null) return '—'
  if (minutes < 60) return `${minutes} min`
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60)
    const rest = minutes % 60
    return rest ? `${hours} h ${rest} min` : `${hours} h`
  }
  const days = Math.round(minutes / (24 * 60))
  return `${days} day${days === 1 ? '' : 's'}`
}
