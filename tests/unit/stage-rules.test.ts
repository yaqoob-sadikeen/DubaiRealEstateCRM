import { describe, expect, it } from 'vitest'
import type { Lead } from '@/data/mockData'
import type { ViewingItem } from '@/lib/crm-types'
import { buildMyDay } from '@/lib/my-day'
import {
  activityEvent,
  callResult,
  coldReason,
  DEFAULT_STAGE_RULES,
  hasQualifyingDetails,
  normalizeStageRules,
  stageAfter,
  stageNoteText,
  withAutomation,
  withStageNotice,
  withTimelineEntries,
  type LeadFacts,
  type StageEvent,
} from '@/lib/stage-rules'

const NOW = new Date('2026-12-19T08:00:00Z')
const ALL = DEFAULT_STAGE_RULES

const facts = (over: Partial<LeadFacts> = {}): LeadFacts => ({
  stage: 'New',
  budget: 0,
  area: 'Not specified',
  bedrooms: 'Not specified',
  ...over,
})
const detailed = (over: Partial<LeadFacts> = {}) => facts({ budget: 2_000_000, area: 'JVC', ...over })

const call = (notes: string) => activityEvent('call', notes)!
const contact = (twoWay: boolean): StageEvent => ({ kind: 'contact', twoWay, reason: 'test' })

describe('reading what happened', () => {
  it('tells answered, unanswered and wrong-number calls apart from the notes', () => {
    expect(callResult('Answered — wants a 2-bed')).toBe('answered')
    expect(callResult('Spoke about JVC')).toBe('answered')
    expect(callResult('No answer')).toBe('unanswered')
    expect(callResult('call back later — driving')).toBe('unanswered')
    expect(callResult('Wrong number')).toBe('wrong-number')
  })

  it('turns logged activities into events', () => {
    expect(call('Answered')).toMatchObject({ kind: 'contact', twoWay: true })
    expect(call('No answer')).toMatchObject({ kind: 'missed-call' })
    expect(call('Making an offer — AED 1.9M')).toMatchObject({ kind: 'offer' })
    expect(activityEvent('call', 'Wrong number')).toBeNull()
    expect(activityEvent('meeting', 'Coffee at the office')).toMatchObject({ kind: 'contact', twoWay: true })
    expect(activityEvent('whatsapp', 'Sent brochure')).toMatchObject({ kind: 'contact', twoWay: false })
    expect(activityEvent('email', 'Sent brochure')).toMatchObject({ kind: 'contact', twoWay: false })
    expect(activityEvent('viewing', 'Saw the unit')).toMatchObject({ kind: 'viewing-done' })
    expect(activityEvent('note', 'Prefers mornings')).toBeNull()
  })
})

describe('moving a lead forward', () => {
  it('New → Contacted on any contact, even one the client did not answer back', () => {
    expect(stageAfter(facts(), contact(false), ALL)).toBe('Contacted')
    expect(stageAfter(facts(), call('Answered'), ALL)).toBe('Contacted')
  })

  it('does not count an unanswered call as contact', () => {
    expect(stageAfter(facts(), call('No answer'), ALL)).toBeNull()
  })

  it('qualifies once there is a budget, an area or bedrooms, and a conversation', () => {
    expect(hasQualifyingDetails(detailed())).toBe(true)
    expect(hasQualifyingDetails(facts({ budget: 2_000_000, bedrooms: '2 BR' }))).toBe(true)
    expect(hasQualifyingDetails(facts({ budget: 2_000_000 }))).toBe(false)
    expect(hasQualifyingDetails(facts({ area: 'JVC' }))).toBe(false)
    // Jumps straight from New when the first call is a real conversation.
    expect(stageAfter(detailed(), call('Answered'), ALL)).toBe('Qualified')
    // A message out is not a conversation…
    expect(stageAfter(detailed({ stage: 'Contacted' }), contact(false), ALL)).toBeNull()
    // …unless the client already took part before.
    expect(stageAfter(detailed({ stage: 'Contacted' }), contact(false), ALL, true)).toBe('Qualified')
    // Filling in the details after a conversation.
    expect(stageAfter(detailed({ stage: 'Contacted' }), { kind: 'details', reason: 'x' }, ALL, true)).toBe('Qualified')
    expect(stageAfter(detailed({ stage: 'Contacted' }), { kind: 'details', reason: 'x' }, ALL, false)).toBeNull()
  })

  it('moves to Viewing when one is booked, and to Negotiation on an offer', () => {
    expect(stageAfter(facts({ stage: 'Contacted' }), { kind: 'viewing-booked', reason: 'x' }, ALL)).toBe('Viewing')
    expect(stageAfter(facts({ stage: 'New' }), { kind: 'viewing-booked', reason: 'x' }, ALL)).toBe('Viewing')
    expect(stageAfter(facts({ stage: 'Viewing' }), { kind: 'offer', reason: 'x' }, ALL)).toBe('Negotiation')
    expect(stageAfter(facts({ stage: 'Viewing' }), { kind: 'viewing-done', reason: 'x' }, ALL)).toBeNull()
  })

  it('never moves a lead back, and never touches Won or Lost', () => {
    expect(stageAfter(facts({ stage: 'Negotiation' }), { kind: 'viewing-booked', reason: 'x' }, ALL)).toBeNull()
    expect(stageAfter(detailed({ stage: 'Viewing' }), call('Answered'), ALL)).toBeNull()
    for (const stage of ['Won', 'Lost'] as const) {
      expect(stageAfter(detailed({ stage }), { kind: 'offer', reason: 'x' }, ALL)).toBeNull()
      expect(stageAfter(detailed({ stage }), call('Answered'), ALL)).toBeNull()
    }
  })

  it('respects rules that are turned off', () => {
    const off = { ...ALL, contacted: false, viewing: false }
    expect(stageAfter(facts(), contact(false), off)).toBeNull()
    expect(stageAfter(facts(), { kind: 'viewing-booked', reason: 'x' }, off)).toBeNull()
    // Qualified still applies on its own.
    expect(stageAfter(detailed(), call('Answered'), off)).toBe('Qualified')
    expect(stageAfter(facts({ stage: 'Viewing' }), { kind: 'offer', reason: 'x' }, { ...ALL, negotiation: false })).toBeNull()
  })

  it('stores settings with every rule present and ignores anything else', () => {
    expect(normalizeStageRules(null)).toEqual(ALL)
    expect(normalizeStageRules({ cold: false, viewing: 'no', extra: true })).toEqual({ ...ALL, cold: false })
  })

  it('writes a short timeline note and toast', () => {
    expect(stageNoteText('Viewing', 'viewing booked for 21 Dec')).toBe(
      'Moved to Viewing automatically: viewing booked for 21 Dec.',
    )
    expect(withStageNotice('Call logged', { stage: 'Contacted' })).toBe('Call logged · moved to Contacted')
    expect(withStageNotice('Call logged', {})).toBe('Call logged')
  })

  it('applies the server’s changes to the lead and timeline on screen', () => {
    const lead = { stage: 'New' as const, missedCalls: 2 }
    expect(withAutomation(lead, { stage: 'Contacted', missedCalls: 0 })).toEqual({ stage: 'Contacted', missedCalls: 0 })
    expect(withAutomation(lead, undefined)).toBe(lead)
    const entry = { id: 'a', occurredAt: '2026-12-19T08:00:00.000Z' }
    const note = { id: 'n', occurredAt: '2026-12-19T08:00:00.001Z' }
    const old = { id: 'o', occurredAt: '2026-12-18T08:00:00.000Z' }
    expect(withTimelineEntries([old], entry, { note }).map((item) => item.id)).toEqual(['n', 'a', 'o'])
    expect(withTimelineEntries([old], entry).map((item) => item.id)).toEqual(['a', 'o'])
  })
})

describe('leads going cold', () => {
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
    lastContactedISO: '2026-12-15T06:00:00Z',
    createdAtISO: '2026-11-01T06:00:00Z',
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

  it('flags three unanswered calls in a row, or three weeks without contact', () => {
    expect(coldReason(lead(), NOW)).toBeNull()
    expect(coldReason(lead({ missedCalls: 3 }), NOW)).toBe('3 unanswered calls in a row')
    expect(coldReason(lead({ lastContactedISO: '2026-11-25T06:00:00Z' }), NOW)).toBe('No contact for 24 days')
    expect(coldReason(lead({ lastContactedISO: null }), NOW)).toBe('No contact for 48 days')
  })

  it('leaves out new, won and lost leads, and leads with a follow-up still ahead', () => {
    for (const stage of ['New', 'Won', 'Lost'] as const) expect(coldReason(lead({ stage, missedCalls: 5 }), NOW)).toBeNull()
    expect(coldReason(lead({ missedCalls: 5, nextFollowUpISO: '2026-12-20T06:00:00Z' }), NOW)).toBeNull()
    expect(coldReason(lead({ missedCalls: 5, nextFollowUpISO: '2026-12-18T06:00:00Z' }), NOW)).toBe('5 unanswered calls in a row')
  })

  it('lists them in My day only when the reminder is on, oldest contact first, skipping booked viewings', () => {
    const leads = [
      lead({ id: 'A', name: 'A', lastContactedISO: '2026-11-20T06:00:00Z' }),
      lead({ id: 'B', name: 'B', missedCalls: 4 }),
      lead({ id: 'C', name: 'C', lastContactedISO: '2026-11-10T06:00:00Z' }),
      lead({ id: 'D', name: 'D', lastContactedISO: '2026-11-10T06:00:00Z', agentId: 'someone-else' }),
      lead({ id: 'E', name: 'E', missedCalls: 3 }),
    ]
    const viewings = [
      { id: 'v', leadId: 'E', status: 'scheduled', scheduledAt: '2026-12-22T08:00:00Z' } as ViewingItem,
    ]
    const base = { leads, tasks: [], viewings, userId: 'a1', everyone: false, now: NOW }
    expect(buildMyDay(base).cold).toEqual([])
    const day = buildMyDay({ ...base, coldReminders: true })
    expect(day.cold.map((entry) => entry.id)).toEqual(['cold:C', 'cold:A', 'cold:B'])
    expect(day.cold[0]).toMatchObject({ kind: 'cold-lead', detail: 'No contact for 39 days · Contacted' })
  })
})
