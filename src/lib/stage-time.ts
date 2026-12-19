// How long leads sit in each stage, where they stall, and how many move on.
// Pure (client-safe, unit-tested). The history comes from the audit log's stage
// changes (by hand, automatic and from deals); a lead with no change has been in
// its current stage since it arrived.

import type { Lead, Stage } from '@/data/mockData'

export type StageChange = { leadId: string | number; from: Stage; to: Stage; at: string }

/** The stages a lead waits in (Won and Lost are where it ends). */
export const OPEN_PIPELINE: readonly Stage[] = ['New', 'Contacted', 'Qualified', 'Viewing', 'Negotiation']
const RANK: Record<Stage, number> = { New: 0, Contacted: 1, Qualified: 2, Viewing: 3, Negotiation: 4, Won: 5, Lost: -1 }

/** Longer than this in a stage counts as stuck. */
export const STALL_DAYS: Record<Stage, number> = { New: 2, Contacted: 7, Qualified: 10, Viewing: 14, Negotiation: 21, Won: 0, Lost: 0 }

const DAY = 24 * 60 * 60 * 1000

export type StageStay = { stage: Stage; start: number; end: number | null }

/** The stages a lead went through, oldest first; the last has no end while the lead is open. */
export function stageStays(lead: Pick<Lead, 'stage' | 'createdAtISO'>, changes: StageChange[], now = Date.now()): StageStay[] {
  const ordered = [...changes].sort((a, b) => a.at.localeCompare(b.at))
  const created = lead.createdAtISO ? new Date(lead.createdAtISO).getTime() : (ordered[0] ? new Date(ordered[0].at).getTime() : now)
  const stays: StageStay[] = []
  let stage: Stage = ordered[0]?.from ?? lead.stage
  let start = created
  for (const change of ordered) {
    const at = Math.max(start, new Date(change.at).getTime())
    stays.push({ stage, start, end: at })
    stage = change.to
    start = at
  }
  stays.push({ stage, start, end: stage === 'Won' || stage === 'Lost' ? start : null })
  return stays
}

/** Days spent in each open stage (finished stays only), summed when a lead came back to a stage. */
function finishedDays(stays: StageStay[]) {
  const days = new Map<Stage, number>()
  for (const stay of stays) {
    if (stay.end === null || !OPEN_PIPELINE.includes(stay.stage)) continue
    days.set(stay.stage, (days.get(stay.stage) ?? 0) + (stay.end - stay.start) / DAY)
  }
  return days
}

const average = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null)
const median = (values: number[]) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}
const round1 = (value: number | null) => (value === null ? null : Math.round(value * 10) / 10)

export type StageTimeRow = {
  stage: Stage
  /** Average and median days, for leads that have moved on from the stage. */
  avgDays: number | null
  medianDays: number | null
  movedOn: number
  /** Leads in the stage now, and how long they have waited on average. */
  waiting: number
  waitingDays: number | null
  /** Leads in the stage now for longer than STALL_DAYS. */
  stuck: number
}

export type AgentStageRow = {
  agentId: string
  agentName: string
  /** Average days per open stage (moved-on leads), null when there is none. */
  days: Record<string, number | null>
  stuck: number
}

export type ConversionRow = { from: Stage; to: Stage; reached: number; converted: number; pct: number | null }

export type StageTimeReport = {
  rows: StageTimeRow[]
  agents: AgentStageRow[]
  conversions: ConversionRow[]
  /** Viewing → Won: of the leads that had a viewing stage, how many became deals. */
  viewingToWon: ConversionRow
  /** Plain sentences about where leads stall, worst first. */
  stalls: string[]
}

const STEPS: Array<[Stage, Stage]> = [
  ['New', 'Contacted'],
  ['Contacted', 'Qualified'],
  ['Qualified', 'Viewing'],
  ['Viewing', 'Negotiation'],
  ['Negotiation', 'Won'],
]

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const daysText = (days: number) => (days < 1 ? 'under a day' : plural(Math.round(days), 'day'))

export function stageTimeReport(leads: Lead[], changes: StageChange[], now = new Date()): StageTimeReport {
  const byLead = new Map<string, StageChange[]>()
  for (const change of changes) {
    const key = String(change.leadId)
    byLead.set(key, [...(byLead.get(key) ?? []), change])
  }
  const nowMs = now.getTime()
  const finished = new Map<Stage, number[]>()
  const waiting = new Map<Stage, number[]>()
  const agentDays = new Map<string, { name: string; days: Map<Stage, number[]>; stuck: number }>()
  const highest: number[] = []

  for (const lead of leads) {
    const stays = stageStays(lead, byLead.get(String(lead.id)) ?? [], nowMs)
    const agentKey = String(lead.agentId ?? '')
    const agent = agentDays.get(agentKey) ?? { name: lead.agent || 'Former staff', days: new Map<Stage, number[]>(), stuck: 0 }
    for (const [stage, days] of finishedDays(stays)) {
      finished.set(stage, [...(finished.get(stage) ?? []), days])
      agent.days.set(stage, [...(agent.days.get(stage) ?? []), days])
    }
    const current = stays[stays.length - 1]
    if (current.end === null && OPEN_PIPELINE.includes(current.stage)) {
      const days = (nowMs - current.start) / DAY
      waiting.set(current.stage, [...(waiting.get(current.stage) ?? []), days])
      if (days > STALL_DAYS[current.stage]) agent.stuck++
    }
    agentDays.set(agentKey, agent)
    highest.push(Math.max(...stays.map((stay) => RANK[stay.stage])))
  }

  const rows: StageTimeRow[] = OPEN_PIPELINE.map((stage) => {
    const done = finished.get(stage) ?? []
    const now = waiting.get(stage) ?? []
    return {
      stage,
      avgDays: round1(average(done)),
      medianDays: round1(median(done)),
      movedOn: done.length,
      waiting: now.length,
      waitingDays: round1(average(now)),
      stuck: now.filter((days) => days > STALL_DAYS[stage]).length,
    }
  })

  const agents: AgentStageRow[] = [...agentDays.entries()]
    .filter(([key]) => key !== '')
    .map(([agentId, agent]) => ({
      agentId,
      agentName: agent.name,
      days: Object.fromEntries(OPEN_PIPELINE.map((stage) => [stage, round1(average(agent.days.get(stage) ?? []))])),
      stuck: agent.stuck,
    }))
    .sort((a, b) => a.agentName.localeCompare(b.agentName))

  const conversion = (from: Stage, to: Stage): ConversionRow => {
    const reached = highest.filter((rank) => rank >= RANK[from]).length
    const converted = highest.filter((rank) => rank >= RANK[to]).length
    return { from, to, reached, converted, pct: reached ? Math.round((converted / reached) * 100) : null }
  }

  // Where leads stall: stages slower than their limit on average, or with leads stuck now.
  const stalls = rows
    .map((row) => {
      const slow = row.avgDays !== null && row.avgDays > STALL_DAYS[row.stage] ? row.avgDays / STALL_DAYS[row.stage] : 0
      const stuckScore = row.stuck / Math.max(1, row.waiting)
      return { row, weight: Math.max(slow, stuckScore * 2) }
    })
    .filter((item) => item.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3)
    .map(({ row }) => {
      const parts: string[] = []
      if (row.avgDays !== null && row.avgDays > STALL_DAYS[row.stage]) {
        parts.push(`${row.stage} leads wait ${daysText(row.avgDays)} on average before moving on`)
      }
      if (row.stuck) {
        parts.push(`${plural(row.stuck, 'lead')} ${row.stuck === 1 ? 'has' : 'have'} been in ${row.stage} for over ${plural(STALL_DAYS[row.stage], 'day')}`)
      }
      return parts.join('; ') + '.'
    })

  return {
    rows,
    agents,
    conversions: STEPS.map(([from, to]) => conversion(from, to)),
    viewingToWon: conversion('Viewing', 'Won'),
    stalls,
  }
}
