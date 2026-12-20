// Unit tests for the pages round: report date ranges and comparisons, the
// report's Excel sheets, and the desktop Calendar week.

import { describe, expect, it } from 'vitest'
import type { Lead, TaskItem } from '@/data/mockData'
import type { DealItem, ViewingItem } from '@/lib/crm-types'
import { calendarItems } from '@/lib/crm-insights'
import { commissionSummary } from '@/lib/deals'
import {
  agentPerformance,
  compareFigures,
  customDatesError,
  inRange,
  leadsInPeriod,
  periodRange,
  previousRange,
  rangeLabel,
  responseStats,
} from '@/lib/reports'
import { reportFileName, reportSheets } from '@/lib/report-export'
import { buildWeek, weekOf, weekSummary, weekTitle } from '@/lib/week-view'
import { xlsxFile } from '@/lib/xlsx'

const NOW = new Date('2026-12-20T11:00:00Z') // Sunday 20 Dec 2026, 15:00 Dubai

const lead = (over: Partial<Lead> = {}): Lead => ({
  id: 'L1',
  name: 'Priya Sharma',
  nationality: 'India',
  flag: '',
  phone: '+971 50 123 4567',
  email: '',
  source: 'Bayut',
  stage: 'Contacted',
  budget: 2_500_000,
  currency: 'AED',
  purpose: 'Investment',
  agent: 'Sam',
  agentId: 'a1',
  nextFollowUp: '',
  lastContacted: '',
  lastContactedISO: '2026-12-01T06:00:00Z',
  createdAtISO: '2026-12-01T06:00:00Z',
  residence: 'UAE',
  language: 'English',
  area: 'Dubai Marina',
  bedrooms: '2 BR',
  financing: 'Cash',
  goldenVisa: false,
  overdue: false,
  sourceDetail: '',
  ...over,
})

const deal = (over: Partial<DealItem>): DealItem =>
  ({
    id: 'D1',
    leadId: 'L1',
    title: 'Marina 2BR',
    stage: 'completed',
    priceAED: 2_000_000,
    commissionAED: 40_000,
    commissionReceivedAED: 0,
    agentId: 'a1',
    agentName: 'Sam',
    closedAt: '2026-12-05T08:00:00Z',
    ...over,
  }) as DealItem

describe('report ranges', () => {
  it('custom dates cover whole Dubai days, both days included', () => {
    const range = periodRange('custom', NOW, { fromKey: '2026-12-01', toKey: '2026-12-10' })
    expect(range.from?.toISOString()).toBe('2026-11-30T20:00:00.000Z')
    expect(range.to?.toISOString()).toBe('2026-12-10T20:00:00.000Z')
    expect(rangeLabel(range, NOW)).toBe('1 – 10 Dec 2026')
  })

  it('other periods run up to now', () => {
    const range = periodRange('month', NOW)
    expect(range.to).toBeNull()
    expect(rangeLabel(range, NOW)).toBe('1 – 20 Dec 2026')
    expect(rangeLabel(periodRange('all', NOW), NOW)).toBe('All time')
    expect(rangeLabel(periodRange('30d', NOW), NOW)).toBe('21 Nov – 20 Dec 2026')
  })

  it('checks custom dates', () => {
    expect(customDatesError({ fromKey: '2026-12-01', toKey: '2026-12-10' }, NOW)).toBe('')
    expect(customDatesError({ fromKey: '2026-12-10', toKey: '2026-12-01' }, NOW)).toMatch(/on or before/)
    expect(customDatesError({ fromKey: '2027-01-01', toKey: '2027-01-02' }, NOW)).toMatch(/up to today/)
    expect(customDatesError({ fromKey: '', toKey: '2026-12-01' }, NOW)).toMatch(/both dates/)
  })

  it('compares this month so far with the same days last month', () => {
    const range = periodRange('month', NOW)
    const before = previousRange('month', range, NOW)!
    expect(before.from?.toISOString()).toBe('2026-10-31T20:00:00.000Z') // 1 Nov, Dubai
    expect(before.to?.toISOString()).toBe('2026-11-20T11:00:00.000Z') // 20 Nov, 15:00 Dubai
    expect(rangeLabel(before, NOW)).toBe('1 – 20 Nov 2026')
  })

  it('compares a year with the same part of last year, and custom dates with the days just before', () => {
    const year = previousRange('year', periodRange('year', NOW), NOW)!
    expect(rangeLabel(year, NOW)).toBe('1 Jan – 20 Dec 2025')
    const custom = previousRange('custom', periodRange('custom', NOW, { fromKey: '2026-12-11', toKey: '2026-12-20' }), NOW)!
    expect(rangeLabel(custom, NOW)).toBe('1 – 10 Dec 2026')
    expect(previousRange('all', periodRange('all', NOW), NOW)).toBeNull()
  })

  it('crossing a year in the label shows both years', () => {
    const range = periodRange('custom', NOW, { fromKey: '2025-12-28', toKey: '2026-01-03' })
    expect(rangeLabel(range, NOW)).toBe('28 Dec 2025 – 3 Jan 2026')
  })

  it('counts leads, viewings and commission only inside the range', () => {
    const range = periodRange('custom', NOW, { fromKey: '2026-12-01', toKey: '2026-12-10' })
    const leads = [
      lead({ id: 'in', createdAtISO: '2026-12-05T10:00:00Z' }),
      lead({ id: 'after', createdAtISO: '2026-12-15T10:00:00Z' }),
      lead({ id: 'before', createdAtISO: '2026-11-20T10:00:00Z' }),
      lead({ id: 'undated', createdAtISO: undefined }),
    ]
    expect(leadsInPeriod(leads, range.from, range.to).map((l) => l.id)).toEqual(['in'])
    expect(leadsInPeriod(leads, null).length).toBe(4)
    const deals = [deal({ id: 'a', closedAt: '2026-12-05T08:00:00Z' }), deal({ id: 'b', closedAt: '2026-12-12T08:00:00Z' })]
    expect(commissionSummary(deals, range.from, range.to).completedDeals).toBe(1)
    expect(commissionSummary(deals, range.from).completedDeals).toBe(2)
    const viewings = [
      { id: 'v1', agentId: 'a1', agentName: 'Sam', status: 'completed', scheduledAt: '2026-12-04T08:00:00Z' },
      { id: 'v2', agentId: 'a1', agentName: 'Sam', status: 'completed', scheduledAt: '2026-12-14T08:00:00Z' },
    ] as ViewingItem[]
    const rows = agentPerformance([leads[0]], viewings, deals, range.from, range.to)
    expect(rows[0].viewingsDone).toBe(1)
    expect(rows[0].commissionAED).toBe(40_000)
    expect(inRange(null, { from: null, to: null })).toBe(true)
    expect(inRange(null, range)).toBe(false)
  })
})

describe('compareFigures', () => {
  it('gives the change as a percentage with an arrow and words', () => {
    expect(compareFigures(118, 100)).toEqual({ text: '▲ 18%', words: 'up 18%', direction: 'up', good: true })
    expect(compareFigures(80, 100)).toMatchObject({ text: '▼ 20%', direction: 'down', good: false })
    expect(compareFigures(5, 5)).toMatchObject({ text: 'No change', good: null })
    expect(compareFigures(3, 0)).toMatchObject({ text: '▲ from 0', good: true })
  })
  it('treats a faster response as good news', () => {
    expect(compareFigures(10, 20, true)).toMatchObject({ direction: 'down', good: true })
    expect(compareFigures(30, 20, true)).toMatchObject({ direction: 'up', good: false })
  })
  it('compares nothing when a figure is missing', () => {
    expect(compareFigures(null, 4)).toBeNull()
    expect(compareFigures(4, null)).toBeNull()
  })
})

describe('report Excel file', () => {
  const input = {
    label: '1 – 20 Dec 2026',
    compareLabel: '1 – 20 Nov 2026',
    total: 12,
    won: 3,
    response: responseStats([]),
    activities: 40,
    money: commissionSummary([deal({})]),
    before: { leads: 10, won: 3, medianMinutes: null, activities: 50, earned: 20_000 },
    steps: [{ stage: 'New' as const, count: 12, pct: 100 }],
    sources: [{ source: 'Bayut', leads: 12, qualified: 6, withViewing: 4, won: 3, conversionPct: 25, commissionAED: 40_000 }],
    agents: [],
    stageRows: [],
    lost: [{ reason: 'Bought elsewhere', count: 2 }],
  }

  it('has a summary with the previous period and the change', () => {
    const sheets = reportSheets(input)
    expect(sheets.map((s) => s.name)).toEqual(['Summary', 'Funnel', 'Lead sources', 'Agents', 'Time in each stage', 'Lost reasons'])
    const summary = sheets[0]
    expect(summary.columns[1].header).toBe('1 – 20 Dec 2026')
    expect(summary.columns[2].header).toBe('1 – 20 Nov 2026')
    expect(summary.rows[0]).toEqual(['New leads', 12, 10, 20])
    expect(summary.rows.find((row) => row[0] === 'Activities logged')).toEqual(['Activities logged', 40, 50, -20])
    expect(summary.rows.find((row) => row[0] === 'Commission earned (AED)')).toEqual(['Commission earned (AED)', 40_000, 20_000, 100])
  })

  it('builds a real workbook with no client details', () => {
    const bytes = xlsxFile(reportSheets(input))
    expect(bytes[0]).toBe(0x50) // "PK": a zip
    const text = new TextDecoder().decode(bytes)
    expect(text).toContain('Bought elsewhere')
    expect(text).not.toContain('Priya')
  })

  it('names the file after the dates', () => {
    expect(reportFileName(periodRange('custom', NOW, { fromKey: '2026-12-01', toKey: '2026-12-10' }), NOW)).toBe(
      'svish-report-2026-12-01-to-2026-12-10.xlsx',
    )
    expect(reportFileName(periodRange('all', NOW), NOW)).toBe('svish-report-all-time.xlsx')
  })
})

describe('Calendar week', () => {
  const leads = [
    lead({ id: 'L1', agentId: 'a1', nextFollowUpISO: '2026-12-21T06:00:00Z' }), // Mon 10:00
    lead({ id: 'L2', name: 'Omar Ali', agentId: 'a2', nextFollowUpISO: '2026-12-23T05:00:00Z' }), // Wed 09:00
    lead({ id: 'L3', stage: 'Lost', agentId: 'a1', nextFollowUpISO: '2026-12-22T05:00:00Z' }), // closed: not shown
  ]
  const tasks: TaskItem[] = [
    { id: 'T1', title: 'Send floor plans', lead: 'Priya Sharma', leadId: 'L1', assigneeId: 'a1', group: 'Upcoming', due: '', dueAt: '2026-12-21T04:00:00Z', done: false },
    { id: 'T2', title: 'Old task', lead: 'General', assigneeId: 'a1', group: 'Completed', due: '', dueAt: '2026-12-22T04:00:00Z', done: true },
    { id: 'T3', title: 'Next week', lead: 'General', assigneeId: 'a1', group: 'Upcoming', due: '', dueAt: '2026-12-29T04:00:00Z', done: false },
  ]
  const viewings = [
    {
      id: 'V1',
      leadId: 'L2',
      leadName: 'Omar Ali',
      propertyId: null,
      propertyTitle: 'Marina Gate 2BR',
      location: 'Dubai Marina',
      scheduledAt: '2026-12-26T10:30:00Z',
      agentId: 'a2',
      agentName: 'Lina',
      status: 'scheduled',
      outcome: '',
    },
  ] as ViewingItem[]
  const items = calendarItems(leads, tasks, viewings)

  it('knows whose each item is', () => {
    expect(items.find((i) => i.id === 'followup:L1')?.ownerId).toBe('a1')
    expect(items.find((i) => i.id === 'task:T1')?.ownerId).toBe('a1')
    expect(items.find((i) => i.id === 'viewing:V1')?.ownerId).toBe('a2')
  })

  it('lays out Monday to Sunday with items in time order', () => {
    const start = weekOf('2026-12-23')
    expect(start).toBe('2026-12-21')
    expect(weekTitle(start)).toBe('21 – 27 Dec')
    const days = buildWeek({ items, startKey: start, userId: 'a1', mine: false, now: new Date('2026-12-22T08:00:00Z') })
    expect(days.map((d) => d.weekday)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(days[0].items.map((i) => i.id)).toEqual(['task:T1', 'followup:L1']) // 08:00 then 10:00
    expect(days[0].items[0].time).toBe('08:00')
    expect(days[1].isToday).toBe(true)
    expect(days[1].items.map((i) => i.id)).toEqual(['task:T2']) // the lost lead's follow-up is left out
    expect(days[5].items.map((i) => i.id)).toEqual(['viewing:V1'])
    expect(days.flatMap((d) => d.items).some((i) => i.id === 'task:T3')).toBe(false) // next week
  })

  it('filters to my items, chosen kinds and open items', () => {
    const mine = buildWeek({ items, startKey: '2026-12-21', userId: 'a1', mine: true })
    expect(mine.flatMap((d) => d.items).map((i) => i.id)).toEqual(['task:T1', 'followup:L1', 'task:T2'])
    const viewingsOnly = buildWeek({ items, startKey: '2026-12-21', userId: 'a1', mine: false, kinds: ['viewing'] })
    expect(viewingsOnly.flatMap((d) => d.items).map((i) => i.id)).toEqual(['viewing:V1'])
    const open = buildWeek({ items, startKey: '2026-12-21', userId: 'a1', mine: true, showDone: false })
    expect(open.flatMap((d) => d.items).some((i) => i.done)).toBe(false)
    expect(weekSummary(buildWeek({ items, startKey: '2026-12-21', userId: 'a1', mine: false }))).toBe('1 viewing · 2 tasks · 2 follow-ups')
    expect(weekSummary(buildWeek({ items, startKey: '2027-02-01', userId: 'a1', mine: false }))).toBe('')
  })
})
