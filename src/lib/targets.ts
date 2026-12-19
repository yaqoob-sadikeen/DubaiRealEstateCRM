// Monthly targets per person and the leaderboard. Pure (client-safe, unit-tested).
// This month's progress counts, in Dubai time:
//   deals      – deals created this month and not cancelled (the agent on the deal)
//   viewings   – viewings done (marked completed) that were scheduled this month
//   commission – company commission on those deals ("commission booked")

import type { Role, TeamMember } from '@/data/mockData'
import type { DealItem, ViewingItem } from '@/lib/crm-types'
import { dubaiDayKey } from '@/lib/dubai-time'

export type TargetItem = {
  userId: string
  /** Dubai month, YYYY-MM. */
  month: string
  deals: number
  viewings: number
  commission: number
}

export const TARGET_MEASURES = [
  { key: 'deals', label: 'Deals' },
  { key: 'viewings', label: 'Viewings' },
  { key: 'commission', label: 'Commission booked' },
] as const
export type TargetMeasure = (typeof TARGET_MEASURES)[number]['key']

/** The Dubai month of a date, YYYY-MM. */
export const monthKey = (date: Date | string = new Date()) => dubaiDayKey(new Date(date)).slice(0, 7)

/** "December 2026". */
export const monthTitle = (month: string) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T12:00:00Z`))

export type TargetProgress = {
  userId: string
  name: string
  role: Role
  avatarUrl?: string | null
  target: TargetItem | null
  done: Record<TargetMeasure, number>
  /** Per measure, % of the target (null when no target is set for it). */
  pct: Record<TargetMeasure, number | null>
  /** Average % over the measures that have a target, capped at 100 each; null with no target. */
  overall: number | null
}

const pctOf = (done: number, target: number) => (target > 0 ? Math.round((done / target) * 100) : null)

/** Who has targets: active managers and agents (the admin sets them, never has one). */
export const targetPeople = (members: TeamMember[]) => members.filter((member) => member.active && member.role !== 'Admin')

/**
 * Everyone's progress for `month`, best first: by overall % of target, then by
 * commission booked, then by name. People without a target still show their numbers.
 */
export function targetProgress(
  members: TeamMember[],
  targets: TargetItem[],
  deals: Pick<DealItem, 'agentId' | 'stage' | 'createdAt' | 'commissionAED'>[],
  viewings: Pick<ViewingItem, 'agentId' | 'status' | 'scheduledAt'>[],
  month: string,
): TargetProgress[] {
  return targetPeople(members)
    .map((member) => {
      const id = String(member.id)
      const target = targets.find((item) => item.userId === id && item.month === month) ?? null
      const myDeals = deals.filter((deal) => deal.agentId === id && deal.stage !== 'cancelled' && monthKey(deal.createdAt) === month)
      const done = {
        deals: myDeals.length,
        viewings: viewings.filter((v) => String(v.agentId) === id && v.status === 'completed' && monthKey(v.scheduledAt) === month).length,
        commission: Math.round(myDeals.reduce((sum, deal) => sum + deal.commissionAED, 0)),
      }
      const pct = {
        deals: pctOf(done.deals, target?.deals ?? 0),
        viewings: pctOf(done.viewings, target?.viewings ?? 0),
        commission: pctOf(done.commission, target?.commission ?? 0),
      }
      const set = Object.values(pct).filter((value): value is number => value !== null)
      return {
        userId: id,
        name: member.name,
        role: member.role,
        avatarUrl: member.avatarUrl,
        target,
        done,
        pct,
        overall: set.length ? Math.round(set.reduce((sum, value) => sum + Math.min(100, value), 0) / set.length) : null,
      }
    })
    .sort(
      (a, b) =>
        (b.overall ?? -1) - (a.overall ?? -1) || b.done.commission - a.done.commission || a.name.localeCompare(b.name),
    )
}

/** Checks a target row from a form; returns the cleaned numbers or an error. */
export function cleanTarget(input: { deals?: unknown; viewings?: unknown; commission?: unknown }) {
  const whole = (value: unknown, max: number) => {
    const n = typeof value === 'string' ? Number(value.replace(/[,\s]/g, '')) : Number(value ?? 0)
    return Number.isFinite(n) && n >= 0 && n <= max ? n : null
  }
  const deals = whole(input.deals, 999)
  const viewings = whole(input.viewings, 999)
  const commission = whole(input.commission, 1_000_000_000)
  if (deals === null || !Number.isInteger(deals)) return 'Deals must be a whole number from 0 to 999.'
  if (viewings === null || !Number.isInteger(viewings)) return 'Viewings must be a whole number from 0 to 999.'
  if (commission === null) return 'Commission must be an amount in AED from 0 to 1,000,000,000.'
  return { deals, viewings, commission: Math.round(commission) }
}
