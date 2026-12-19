import { describe, expect, it } from 'vitest'
import type { Lead, TeamMember } from '@/data/mockData'
import type { DealItem, ViewingItem } from '@/lib/crm-types'
import { byScore, leadScore, scoreLabel, scoreMap } from '@/lib/lead-score'
import { duplicateReason, duplicatesOf, mergedStage, mergeScreenLeads } from '@/lib/lead-merge'
import { stageStays, stageTimeReport, type StageChange } from '@/lib/stage-time'
import { cleanTarget, monthKey, monthTitle, targetProgress, type TargetItem } from '@/lib/targets'

const NOW = new Date('2026-12-19T08:00:00Z') // Saturday, 12:00 Dubai
const DAY = 24 * 60 * 60 * 1000
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY).toISOString()

const lead = (over: Partial<Lead> = {}): Lead => ({
  id: 'L1',
  name: 'Priya Sharma',
  nationality: 'Indian',
  flag: '',
  phone: '+971 50 123 4567',
  email: 'priya@example.com',
  source: 'Bayut',
  stage: 'Contacted',
  budget: 0,
  currency: 'AED',
  purpose: 'Investment',
  agent: 'Sam',
  agentId: 'a1',
  nextFollowUp: '',
  lastContacted: '',
  lastContactedISO: daysAgo(1),
  createdAtISO: daysAgo(30),
  residence: 'UAE',
  language: 'English',
  area: 'Not specified',
  bedrooms: 'Not specified',
  financing: 'Cash',
  goldenVisa: false,
  overdue: false,
  sourceDetail: '',
  ...over,
})

describe('time in each stage', () => {
  it('turns stage changes into stays, the last one open', () => {
    const changes: StageChange[] = [
      { leadId: 'L1', from: 'New', to: 'Contacted', at: daysAgo(28) },
      { leadId: 'L1', from: 'Contacted', to: 'Viewing', at: daysAgo(20) },
    ]
    const stays = stageStays(lead(), changes, NOW.getTime())
    expect(stays.map((s) => [s.stage, s.end === null ? null : Math.round((s.end - s.start) / DAY)])).toEqual([
      ['New', 2],
      ['Contacted', 8],
      ['Viewing', null],
    ])
    // No history: in the current stage since it arrived; Won/Lost close at once.
    expect(stageStays(lead({ stage: 'Qualified' }), [], NOW.getTime())).toEqual([
      { stage: 'Qualified', start: new Date(daysAgo(30)).getTime(), end: null },
    ])
  })

  it('averages waits per stage, counts leads waiting and stuck, and finds where leads stall', () => {
    const leads = [
      lead({ id: 'A', stage: 'Qualified', agentId: 'a1', agent: 'Sam' }),
      lead({ id: 'B', stage: 'Won', agentId: 'a2', agent: 'Ria' }),
      lead({ id: 'C', stage: 'Viewing', agentId: 'a1', agent: 'Sam' }),
      lead({ id: 'D', stage: 'Lost', agentId: 'a2', agent: 'Ria' }),
    ]
    const changes: StageChange[] = [
      // A: New 1 day, Contacted 5 days, Qualified for 24 days now (stuck: over 10).
      { leadId: 'A', from: 'New', to: 'Contacted', at: daysAgo(29) },
      { leadId: 'A', from: 'Contacted', to: 'Qualified', at: daysAgo(24) },
      // B: walked to Won.
      { leadId: 'B', from: 'New', to: 'Contacted', at: daysAgo(29) },
      { leadId: 'B', from: 'Contacted', to: 'Qualified', at: daysAgo(26) },
      { leadId: 'B', from: 'Qualified', to: 'Viewing', at: daysAgo(10) },
      { leadId: 'B', from: 'Viewing', to: 'Negotiation', at: daysAgo(6) },
      { leadId: 'B', from: 'Negotiation', to: 'Won', at: daysAgo(2) },
      // C: jumped to Viewing after 2 days.
      { leadId: 'C', from: 'New', to: 'Viewing', at: daysAgo(28) },
      // D: lost from Contacted.
      { leadId: 'D', from: 'New', to: 'Contacted', at: daysAgo(29) },
      { leadId: 'D', from: 'Contacted', to: 'Lost', at: daysAgo(15) },
    ]
    const report = stageTimeReport(leads, changes, NOW)
    const row = (stage: string) => report.rows.find((r) => r.stage === stage)!
    expect(row('New')).toMatchObject({ avgDays: 1.3, movedOn: 4, waiting: 0 })
    expect(row('Contacted')).toMatchObject({ avgDays: 7.3, medianDays: 5, movedOn: 3 })
    expect(row('Qualified')).toMatchObject({ avgDays: 16, movedOn: 1, waiting: 1, waitingDays: 24, stuck: 1 })
    expect(row('Viewing')).toMatchObject({ waiting: 1, stuck: 1 })
    expect(report.stalls[0]).toBe('Qualified leads wait 16 days on average before moving on; 1 lead has been in Qualified for over 10 days.')
    // Of 2 leads that had a viewing stage, 1 became a deal.
    expect(report.viewingToWon).toMatchObject({ reached: 2, converted: 1, pct: 50 })
    expect(report.conversions[0]).toMatchObject({ from: 'New', to: 'Contacted', reached: 4, converted: 4, pct: 100 })
    expect(report.agents.map((a) => [a.agentName, a.days.New, a.stuck])).toEqual([
      ['Ria', 1, 0],
      ['Sam', 1.5, 2],
    ])
  })
})

describe('hot lead score', () => {
  it('rewards replies, viewings and budget; marks quiet leads down', () => {
    const hot = leadScore(
      lead({ stage: 'Viewing', lastReplyISO: daysAgo(1), budget: 3_000_000 }),
      [{ leadId: 'L1', status: 'scheduled', scheduledAt: new Date(NOW.getTime() + DAY).toISOString() }],
      NOW,
    )!
    expect(hot.score).toBe(32 + 25 + 15 + 11)
    expect(hot.label).toBe('Hot')
    expect(hot.reasons).toEqual(['Viewing stage', 'Replied yesterday', 'Viewing booked', 'Budget 3M AED'])

    const cold = leadScore(lead({ stage: 'Contacted', lastContactedISO: daysAgo(25), missedCalls: 3 }), [], NOW)!
    expect(cold.score).toBe(0)
    expect(cold.label).toBe('Cold')
    expect(cold.reasons).toContain('No contact for 25 days')

    // A brand-new portal lead gets a boost to be called first.
    const fresh = leadScore(lead({ stage: 'New', lastContactedISO: null, createdAtISO: daysAgo(0.2) }), [], NOW)!
    expect(fresh.reasons).toContain('Arrived in the last 24 hours')
    expect(fresh.score).toBe(20)
  })

  it('has no score for Won or Lost, converts budgets to AED, and sorts hottest first', () => {
    expect(leadScore(lead({ stage: 'Won' }), [], NOW)).toBeNull()
    expect(leadScore(lead({ budget: 1_500_000, currency: 'USD' }), [], NOW)!.reasons.join()).toContain('USD')
    expect([scoreLabel(60), scoreLabel(59), scoreLabel(35), scoreLabel(34)]).toEqual(['Hot', 'Warm', 'Warm', 'Cold'])
    const leads = [lead({ id: 'a', stage: 'Lost' }), lead({ id: 'b' }), lead({ id: 'c', stage: 'Negotiation', lastReplyISO: daysAgo(2) })]
    expect(byScore(leads, scoreMap(leads, [], NOW)).map((l) => l.id)).toEqual(['c', 'b', 'a'])
  })
})

describe('merging duplicates', () => {
  it('finds leads with the same phone, WhatsApp or email', () => {
    const me = lead({ id: 'me' })
    const others = [
      lead({ id: 'phone', phone: '050 123 4567', email: '' }),
      lead({ id: 'email', phone: '+44 20 7946 0000', email: 'PRIYA@example.com' }),
      lead({ id: 'wa', phone: '+44 20 7946 0001', email: '', whatsapp: '00971501234567' }),
      lead({ id: 'none', phone: '+44 20 7946 0002', email: 'other@example.com' }),
      me,
    ]
    expect(duplicatesOf(me, others).map((l) => l.id)).toEqual(['phone', 'email', 'wa'])
    expect(duplicateReason(me, others[1])).toBe('Same email')
    expect(duplicateReason(me, lead({ id: 'x' }))).toBe('Same phone and email')
  })

  it('keeps the furthest stage, Won only with a live deal, Lost only when both were lost', () => {
    expect(mergedStage('Contacted', 'Viewing', false)).toBe('Viewing')
    expect(mergedStage('Negotiation', 'New', false)).toBe('Negotiation')
    expect(mergedStage('Lost', 'Qualified', false)).toBe('Qualified')
    expect(mergedStage('Lost', 'Lost', false)).toBe('Lost')
    expect(mergedStage('New', 'Lost', true)).toBe('Won')
    expect(mergedStage('Won', 'New', false)).toBe('Negotiation')
  })

  it('fills empty details from the duplicate and keeps the latest contact', () => {
    const keep = lead({ email: '', area: 'Not specified', budget: 0, lastContactedISO: daysAgo(5) })
    const dup = lead({ id: 'L2', email: 'p@x.com', area: 'JVC', budget: 1_200_000, currency: 'AED', stage: 'Qualified', lastContactedISO: daysAgo(1), goldenVisa: true })
    const merged = mergeScreenLeads(keep, dup)
    expect(merged).toMatchObject({ id: 'L1', email: 'p@x.com', area: 'JVC', budget: 1_200_000, stage: 'Qualified', goldenVisa: true, lastContactedISO: daysAgo(1) })
    // Details already on the kept lead stay.
    expect(mergeScreenLeads(lead({ area: 'Marina' }), dup).area).toBe('Marina')
  })
})

describe('targets and leaderboard', () => {
  const member = (id: string, name: string, role: TeamMember['role'] = 'Agent'): TeamMember => ({
    id, name, email: '', role, initials: '', languages: [], active: true, openLeads: 0,
  })
  const members = [member('a1', 'Sam'), member('a2', 'Ria'), member('m1', 'Mo', 'Manager'), member('x', 'Admin', 'Admin')]
  const month = monthKey(NOW)
  const deal = (agentId: string, commissionAED: number, createdAt = daysAgo(3), stage: DealItem['stage'] = 'reserved') =>
    ({ agentId, commissionAED, createdAt, stage }) as DealItem
  const viewing = (agentId: string, status: ViewingItem['status'] = 'completed', scheduledAt = daysAgo(4)) =>
    ({ agentId, status, scheduledAt }) as ViewingItem

  it('works in Dubai months', () => {
    expect(monthKey(new Date('2026-11-30T21:00:00Z'))).toBe('2026-12') // 01:00 Dubai on 1 December
    expect(monthTitle('2026-12')).toBe('December 2026')
  })

  it('counts this month’s deals, viewings done and commission booked, best first', () => {
    const targets: TargetItem[] = [
      { userId: 'a1', month, deals: 2, viewings: 4, commission: 100_000 },
      { userId: 'a2', month, deals: 1, viewings: 0, commission: 0 },
    ]
    const deals = [
      deal('a1', 60_000),
      deal('a1', 30_000, daysAgo(40)), // last month
      deal('a1', 50_000, daysAgo(2), 'cancelled'),
      deal('a2', 20_000),
    ]
    const viewings = [viewing('a1'), viewing('a1'), viewing('a1', 'scheduled'), viewing('a2', 'no-show')]
    const board = targetProgress(members, targets, deals, viewings, month)
    expect(board.map((r) => r.name)).toEqual(['Ria', 'Sam', 'Mo'])
    const sam = board.find((r) => r.userId === 'a1')!
    expect(sam.done).toEqual({ deals: 1, viewings: 2, commission: 60_000 })
    expect(sam.pct).toEqual({ deals: 50, viewings: 50, commission: 60 })
    expect(sam.overall).toBe(53)
    // Over 100% counts as 100 in the overall; only measures with a target count.
    expect(board[0]).toMatchObject({ userId: 'a2', overall: 100, pct: { deals: 100, viewings: null, commission: null } })
    // No target: numbers still show, ranked last. The admin never appears.
    expect(board[2]).toMatchObject({ name: 'Mo', overall: null })
  })

  it('checks target numbers', () => {
    expect(cleanTarget({ deals: '3', viewings: 10, commission: '150,000' })).toEqual({ deals: 3, viewings: 10, commission: 150_000 })
    expect(cleanTarget({ deals: 1.5, viewings: 0, commission: 0 })).toMatch(/whole number/)
    expect(cleanTarget({ deals: 0, viewings: -1, commission: 0 })).toMatch(/Viewings/)
    expect(cleanTarget({ deals: 0, viewings: 0, commission: 'lots' })).toMatch(/Commission/)
  })
})
