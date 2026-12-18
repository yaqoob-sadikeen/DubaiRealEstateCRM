import { describe, expect, it } from 'vitest'
import type { Lead, TaskItem, TeamMember } from '@/data/mockData'
import {
  agentLoads,
  assignableMembers,
  buildAlerts,
  calendarItems,
  dashboardStats,
  followUpsDue,
  monthGrid,
  ownerLabel,
  regroupTasks,
  shiftMonth,
} from '@/lib/crm-insights'
import { diff } from '@/lib/record-diff'
import { rateLimit, resetRateLimit } from '@/lib/rate-limit'

const NOW = new Date('2026-12-10T08:00:00Z') // Thursday, 12:00 in Dubai
const hours = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString()

const member = (over: Partial<TeamMember>): TeamMember =>
  ({ id: 'p', name: 'Person', email: '', role: 'Agent', initials: 'P', languages: [], active: true, openLeads: 0, teamId: 't1', ...over }) as TeamMember

const lead = (over: Partial<Lead>): Lead => ({
  id: over.id ?? 'L1',
  name: 'Client',
  nationality: 'India',
  flag: '',
  phone: '+971 50 000 0000',
  email: '',
  source: 'Bayut',
  stage: 'New',
  budget: 1_000_000,
  currency: 'AED',
  purpose: 'Investment',
  agent: '',
  agentId: null,
  nextFollowUp: '',
  nextFollowUpISO: null,
  lastContacted: '',
  residence: 'UAE',
  language: 'English',
  area: '',
  bedrooms: '',
  financing: 'Unknown',
  goldenVisa: false,
  overdue: false,
  sourceDetail: '',
  createdAtISO: NOW.toISOString(),
  ...over,
})

describe('dashboard numbers', () => {
  it('counts new leads this week vs last week', () => {
    const leads = [
      lead({ id: 'a', createdAtISO: hours(-24) }), // Wednesday
      lead({ id: 'b', createdAtISO: hours(-72) }), // Monday
      lead({ id: 'c', createdAtISO: hours(-24 * 8) }), // last week
    ]
    const stats = dashboardStats(leads, NOW)
    expect(stats.newThisWeek).toBe(2)
    expect(stats.newWeekChange).toBe(100)
  })

  it('treats overdue and due-today follow-ups as due, but not closed leads', () => {
    const leads = [
      lead({ id: 'overdue', nextFollowUpISO: hours(-2) }),
      lead({ id: 'later-today', nextFollowUpISO: hours(4) }),
      lead({ id: 'tomorrow', nextFollowUpISO: hours(24) }),
      lead({ id: 'won', stage: 'Won', nextFollowUpISO: hours(-2) }),
    ]
    expect(followUpsDue(leads, NOW).map((l) => l.id)).toEqual(['overdue', 'later-today'])
    expect(dashboardStats(leads, NOW)).toMatchObject({ dueToday: 2, overdue: 1 })
  })

  it('values negotiations in AED', () => {
    const stats = dashboardStats([lead({ stage: 'Negotiation', budget: 1_000_000, currency: 'USD' })], NOW)
    expect(stats.negotiatingValueAED).toBe(3_672_500)
  })

  it('counts agent loads by id, so two agents with one name stay separate', () => {
    const members = [
      { id: 'a1', name: 'Sam', role: 'Agent', active: true },
      { id: 'a2', name: 'Sam', role: 'Agent', active: true },
    ] as TeamMember[]
    const loads = agentLoads([lead({ agentId: 'a2' }), lead({ id: 'L2', agentId: 'a2' })], members)
    expect(loads.find((m) => m.id === 'a1')?.count).toBe(0)
    expect(loads.find((m) => m.id === 'a2')?.count).toBe(2)
  })
})

describe('tasks and reminders', () => {
  const task = (over: Partial<TaskItem>): TaskItem => ({
    id: 't',
    title: 'Task',
    lead: 'General',
    group: 'Upcoming',
    due: '',
    done: false,
    ...over,
  })

  it('groups tasks by due time', () => {
    const grouped = regroupTasks(
      [
        task({ id: 'past', dueAt: hours(-1) }),
        task({ id: 'today', dueAt: hours(3) }),
        task({ id: 'later', dueAt: hours(30) }),
        task({ id: 'done', dueAt: hours(-1), done: true }),
      ],
      NOW,
    )
    expect(grouped.map((t) => t.group)).toEqual(['Overdue', 'Today', 'Upcoming', 'Completed'])
  })

  it('builds reminders, overdue first', () => {
    const leads = [lead({ id: 'x', name: 'Overdue lead', nextFollowUpISO: hours(-1) })]
    const tasks = [task({ id: 'y', title: 'Due later', dueAt: hours(2) })]
    expect(buildAlerts(leads, tasks, NOW).map((a) => a.kind)).toEqual(['overdue-followup', 'task-today'])
  })

  it('lists active agents and managers as owners, and counts open leads per person', () => {
    const people = [
      member({ id: 'a', name: 'Zed', role: 'Agent' }),
      member({ id: 'm', name: 'Mona', role: 'Manager' }),
      member({ id: 'x', name: 'Gone', role: 'Agent', active: false }),
    ]
    expect(assignableMembers(people).map((p) => p.id)).toEqual(['m', 'a'])
    expect(ownerLabel(people[1], people)).toBe('Mona · Manager')
    expect(ownerLabel(people[0], people)).toBe('Zed')
    const loads = agentLoads([lead({ id: '1', agentId: 'm' }), lead({ id: '2', agentId: 'm' })], people)
    expect(loads.map((p) => [p.id, p.count])).toEqual([['m', 2], ['a', 0]])
    expect(agentLoads([], people).map((p) => p.id)).toEqual(['a'])
  })

  it('puts follow-ups and tasks on the right calendar days', () => {
    const items = calendarItems([lead({ nextFollowUpISO: hours(20) })], [task({ dueAt: hours(-30) })])
    expect(items.map((i) => i.dayKey)).toEqual(['2026-12-09', '2026-12-11'])
  })

  it('builds Monday-first month grids', () => {
    const grid = monthGrid('2026-12')
    expect(grid[0]).toBe('2026-11-30')
    expect(grid).toContain('2026-12-31')
    expect(grid.length % 7).toBe(0)
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
  })
})

describe('audit diff', () => {
  it('records only changed fields, with dates as text', () => {
    const before = { stage: 'new', budget: 1, nextFollowUp: new Date('2026-12-10T08:00:00Z'), name: 'A' }
    const after = { stage: 'contacted', budget: 1, nextFollowUp: new Date('2026-12-11T08:00:00Z') }
    expect(diff(before, after, ['stage', 'budget', 'nextFollowUp', 'name'])).toEqual({
      stage: ['new', 'contacted'],
      nextFollowUp: ['2026-12-10T08:00:00.000Z', '2026-12-11T08:00:00.000Z'],
    })
  })
})

describe('rate limiting', () => {
  it('allows up to the limit, then refuses with a wait time', () => {
    const key = `test:${Math.random()}`
    for (let i = 0; i < 3; i++) expect(rateLimit(key, 3, 60_000).ok).toBe(true)
    const blocked = rateLimit(key, 3, 60_000)
    expect(blocked.ok).toBe(false)
    expect(blocked.retryAfterSec).toBeGreaterThan(0)
    resetRateLimit(key)
    expect(rateLimit(key, 3, 60_000).ok).toBe(true)
  })
})
