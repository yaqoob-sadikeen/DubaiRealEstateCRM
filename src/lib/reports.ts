// Report figures computed from the leads, viewings and deals a person may see.
// Pure functions: the same numbers on desktop, mobile and in the tests.

import type { Lead, Stage } from '@/data/mockData'
import type { DealItem, ViewingItem } from '@/lib/crm-types'
import { addDaysToKey, dubaiDayKey, dubaiDayStart } from '@/lib/dubai-time'

export type ReportPeriod = 'month' | '30d' | 'quarter' | 'year' | 'all'

export const PERIOD_LABELS: Record<ReportPeriod, string> = {
  month: 'This month',
  '30d': 'Last 30 days',
  quarter: 'This quarter',
  year: 'This year',
  all: 'All time',
}

/** Start of the period in Dubai time, or null for all time. */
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

const since = (iso: string | null | undefined, from: Date | null) => !from || (Boolean(iso) && new Date(iso!) >= from)

/** Leads created in the period (leads without a date count only for "all time"). */
export const leadsInPeriod = (leads: Lead[], from: Date | null) => leads.filter((lead) => since(lead.createdAtISO, from))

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
    if (viewing.status === 'completed' && viewing.agentId && since(viewing.scheduledAt, from)) {
      row(viewing.agentId, viewing.agentName).viewingsDone++
    }
  }
  for (const deal of deals) {
    if (deal.stage === 'completed' && since(deal.closedAt, from)) row(deal.agentId, deal.agentName).commissionAED += deal.commissionAED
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
