// Reports → Download Excel: the figures on screen as a workbook (written by
// src/lib/xlsx.ts in the browser). Pure. Totals, sources, agents and stages only:
// no client names, phone numbers or notes.

import type { FunnelStep, ResponseStats, SourceRow, AgentRow, ReportRange } from '@/lib/reports'
import type { CommissionSummary } from '@/lib/deals'
import type { StageTimeRow } from '@/lib/stage-time'
import type { Cell, Sheet } from '@/lib/xlsx'
import { dubaiDayKey } from '@/lib/dubai-time'

export type ReportExportInput = {
  label: string
  compareLabel: string
  total: number
  won: number
  response: ResponseStats
  activities: number
  money: CommissionSummary
  /** The previous period's headline figures, when there is one. */
  before: { leads: number; won: number; medianMinutes: number | null; activities: number | null; earned: number } | null
  steps: FunnelStep[]
  sources: SourceRow[]
  agents: AgentRow[]
  stageRows: StageTimeRow[]
  lost: Array<{ reason: string; count: number }>
}

const change = (now: number | null, then: number | null): Cell =>
  now === null || then === null || then === 0 ? null : Math.round(((now - then) / Math.abs(then)) * 1000) / 10

export function reportSheets(input: ReportExportInput): Sheet[] {
  const b = input.before
  const winRate = input.total ? Math.round((input.won / input.total) * 1000) / 10 : null
  return [
    {
      name: 'Summary',
      columns: [
        { header: 'Figure', width: 34 },
        { header: input.label, kind: 'number', width: 20 },
        { header: b ? input.compareLabel : 'Previous period', kind: 'number', width: 20 },
        { header: 'Change %', kind: 'percent', width: 12 },
      ],
      rows: [
        ['New leads', input.total, b?.leads ?? null, change(input.total, b?.leads ?? null)],
        ['Won', input.won, b?.won ?? null, change(input.won, b?.won ?? null)],
        ['Won, % of new leads', winRate, null, null],
        ['Median first response (minutes)', input.response.medianMinutes, b?.medianMinutes ?? null, change(input.response.medianMinutes, b?.medianMinutes ?? null)],
        ['Not contacted yet', input.response.notContacted, null, null],
        ['Activities logged', input.activities, b?.activities ?? null, change(input.activities, b?.activities ?? null)],
        ['Commission earned (AED)', input.money.earnedCommission, b?.earned ?? null, change(input.money.earnedCommission, b?.earned ?? null)],
        ['Completed deals', input.money.completedDeals, null, null],
        ['Commission in pipeline now (AED)', input.money.pipelineCommission, null, null],
        ['Open deals now', input.money.openDeals, null, null],
      ],
    },
    {
      name: 'Funnel',
      columns: [{ header: 'Stage reached', width: 18 }, { header: 'Leads', kind: 'number' }, { header: '% of new leads', kind: 'percent', width: 16 }],
      rows: input.steps.map((step) => [step.stage, step.count, step.pct]),
    },
    {
      name: 'Lead sources',
      columns: [
        { header: 'Source', width: 22 },
        { header: 'Leads', kind: 'number' },
        { header: 'Qualified', kind: 'number' },
        { header: 'Viewing', kind: 'number' },
        { header: 'Won', kind: 'number' },
        { header: 'Conversion %', kind: 'percent', width: 14 },
        { header: 'Commission (AED)', kind: 'money', width: 18 },
      ],
      rows: input.sources.map((row) => [row.source, row.leads, row.qualified, row.withViewing, row.won, row.conversionPct, row.commissionAED]),
    },
    {
      name: 'Agents',
      columns: [
        { header: 'Agent', width: 24 },
        { header: 'Leads', kind: 'number' },
        { header: 'Contacted %', kind: 'percent', width: 13 },
        { header: 'Median response (min)', kind: 'number', width: 22 },
        { header: 'Viewings done', kind: 'number', width: 14 },
        { header: 'Won', kind: 'number' },
        { header: 'Commission (AED)', kind: 'money', width: 18 },
      ],
      rows: input.agents.map((row) => [
        row.agentName || 'Former staff',
        row.leads,
        row.contactedPct,
        row.medianResponseMinutes,
        row.viewingsDone,
        row.won,
        row.commissionAED,
      ]),
    },
    {
      name: 'Time in each stage',
      columns: [
        { header: 'Stage', width: 16 },
        { header: 'Average days', kind: 'number', width: 14 },
        { header: 'Median days', kind: 'number', width: 14 },
        { header: 'Moved on', kind: 'number' },
        { header: 'Waiting now', kind: 'number', width: 13 },
        { header: 'Stuck now', kind: 'number' },
      ],
      rows: input.stageRows.map((row) => [row.stage, row.avgDays, row.medianDays, row.movedOn, row.waiting, row.stuck]),
    },
    {
      name: 'Lost reasons',
      columns: [{ header: 'Reason', width: 36 }, { header: 'Leads', kind: 'number' }],
      rows: input.lost.map((row) => [row.reason, row.count]),
    },
  ]
}

/** "svish-report-2026-12-01-to-2026-12-20.xlsx" ("…-all-time.xlsx" for all time). */
export function reportFileName(range: ReportRange, now: Date = new Date()) {
  if (!range.from) return 'svish-report-all-time.xlsx'
  const first = dubaiDayKey(range.from)
  const last = dubaiDayKey(new Date((range.to ?? now).getTime() - 1))
  return first === last ? `svish-report-${first}.xlsx` : `svish-report-${first}-to-${last}.xlsx`
}
