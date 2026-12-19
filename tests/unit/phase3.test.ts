import { describe, expect, it } from 'vitest'
import type { Lead } from '@/data/mockData'
import { googleCalendarUrl, icsFile } from '@/lib/calendar'
import { emptyKyc, kycComplete, kycDoneCount, kycNeedsReview } from '@/lib/compliance'
import type { DealItem, KycRecord, ViewingItem } from '@/lib/crm-types'
import {
  agentCommission,
  amlReportMissing,
  amlReportNeeded,
  commissionByAgent,
  commissionFor,
  commissionSummary,
  overduePayments,
} from '@/lib/deals'
import {
  agentPerformance,
  formatMinutes,
  funnel,
  leadsInPeriod,
  lostReasons,
  periodStart,
  responseStats,
  sourcePerformance,
} from '@/lib/reports'

const NOW = new Date('2026-12-10T08:00:00Z') // Thursday, 12:00 Dubai

const lead = (over: Partial<Lead> = {}): Lead => ({
  id: 'L1',
  name: 'Priya Sharma',
  nationality: 'India',
  flag: '',
  phone: '+971 50 123 4567',
  email: '',
  source: 'Bayut',
  stage: 'New',
  budget: 2_500_000,
  currency: 'AED',
  purpose: 'Investment',
  agent: 'Sam',
  agentId: 'a1',
  nextFollowUp: '',
  lastContacted: '',
  createdAtISO: '2026-12-08T06:00:00Z',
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

const deal = (over: Partial<DealItem> = {}): DealItem => ({
  id: 'D1',
  leadId: 'L1',
  leadName: 'Priya Sharma',
  propertyId: null,
  propertyTitle: '',
  title: 'Marina Vista 1204',
  dealType: 'secondary',
  stage: 'reserved',
  priceAED: 2_000_000,
  commissionPct: 2,
  commissionAED: 40_000,
  agentSharePct: 50,
  commissionReceivedAED: 0,
  paymentMethod: 'bank-transfer',
  cashAmountAED: null,
  amlReportRef: '',
  agentId: 'a1',
  agentName: 'Sam',
  teamId: 't1',
  expectedCloseAt: null,
  closedAt: null,
  cancelReason: '',
  notes: '',
  createdAt: '2026-12-01T06:00:00Z',
  payments: [],
  payouts: [],
  kycComplete: false,
  ...over,
})

describe('commission', () => {
  it('works out the company and agent commission', () => {
    expect(commissionFor(2_480_000, 2)).toBe(49_600)
    expect(commissionFor(1_234_567, 5)).toBe(61_728.35)
    expect(agentCommission({ commissionAED: 49_600, agentSharePct: 40 })).toBe(19_840)
  })

  it('totals the pipeline and the earned commission for a period', () => {
    const deals = [
      deal({ id: 'open', stage: 'contract' }),
      deal({ id: 'done', stage: 'completed', closedAt: '2026-12-05T06:00:00Z', commissionReceivedAED: 10_000 }),
      deal({ id: 'old', stage: 'completed', closedAt: '2026-10-05T06:00:00Z' }),
      deal({ id: 'gone', stage: 'cancelled', closedAt: '2026-12-06T06:00:00Z' }),
    ]
    const summary = commissionSummary(deals, new Date('2026-12-01T00:00:00+04:00'))
    expect(summary).toMatchObject({
      openDeals: 1,
      openValue: 2_000_000,
      pipelineCommission: 40_000,
      completedDeals: 1,
      earnedCommission: 40_000,
      receivedCommission: 10_000,
      outstandingCommission: 30_000,
    })
  })

  it('lists commission per agent, with the share still to be paid', () => {
    const rows = commissionByAgent([
      deal({ stage: 'completed', closedAt: '2026-12-05T06:00:00Z', commissionReceivedAED: 20_000 }),
      deal({ id: 'D2', stage: 'reserved' }),
      deal({ id: 'D3', agentId: 'a2', agentName: 'Lina', stage: 'completed', closedAt: '2026-12-02T06:00:00Z', commissionAED: 100_000, agentSharePct: 40 }),
    ])
    expect(rows.map((row) => row.agentName)).toEqual(['Lina', 'Sam'])
    expect(rows[1]).toMatchObject({ openDeals: 1, completedDeals: 1, companyCommission: 40_000, agentCommission: 20_000, agentPending: 10_000 })
    expect(rows[0]).toMatchObject({ agentCommission: 40_000, agentPending: 40_000 })
  })

  it('finds overdue client payments', () => {
    const d = deal({
      payments: [
        { id: 'p1', label: 'Booking', amountAED: 1, dueAt: '2026-12-01T00:00:00Z', status: 'pending', receivedAt: null, reference: '' },
        { id: 'p2', label: 'Paid', amountAED: 1, dueAt: '2026-12-01T00:00:00Z', status: 'received', receivedAt: null, reference: '' },
        { id: 'p3', label: 'Later', amountAED: 1, dueAt: '2027-01-01T00:00:00Z', status: 'pending', receivedAt: null, reference: '' },
      ],
    })
    expect(overduePayments(d, NOW).map((p) => p.id)).toEqual(['p1'])
  })
})

describe('anti-money-laundering flag', () => {
  it('flags cash sales of AED 55,000 or more and any virtual-asset payment', () => {
    expect(amlReportNeeded(deal({ paymentMethod: 'cash' }))).toBe(true)
    expect(amlReportNeeded(deal({ paymentMethod: 'cash', priceAED: 50_000 }))).toBe(false)
    expect(amlReportNeeded(deal({ paymentMethod: 'mixed', cashAmountAED: 55_000 }))).toBe(true)
    expect(amlReportNeeded(deal({ paymentMethod: 'mixed', cashAmountAED: 54_999 }))).toBe(false)
    expect(amlReportNeeded(deal({ paymentMethod: 'virtual-assets' }))).toBe(true)
    expect(amlReportNeeded(deal({ paymentMethod: 'mortgage' }))).toBe(false)
  })
  it('does not flag rentals or cancelled deals, and clears once the report is recorded', () => {
    expect(amlReportNeeded(deal({ paymentMethod: 'cash', dealType: 'rental' }))).toBe(false)
    expect(amlReportNeeded(deal({ paymentMethod: 'cash', stage: 'cancelled' }))).toBe(false)
    expect(amlReportMissing(deal({ paymentMethod: 'cash' }))).toBe(true)
    expect(amlReportMissing(deal({ paymentMethod: 'cash', amlReportRef: 'REAR-2026-001' }))).toBe(false)
  })
})

describe('KYC checklist', () => {
  const ticked = (keys: string[], over: Partial<KycRecord> = {}): KycRecord => ({
    ...emptyKyc(),
    checks: Object.fromEntries(keys.map((key) => [key, { at: '2026-12-01', by: 'Sam' }])),
    ...over,
  })
  const all = ['id-document', 'proof-of-address', 'source-of-funds', 'pep-screening', 'sanctions-screening']
  it('is complete only with every check ticked and a risk level', () => {
    expect(kycDoneCount(ticked(['id-document']))).toBe(1)
    expect(kycComplete(ticked(all))).toBe(false)
    expect(kycComplete(ticked(all, { riskLevel: 'low' }))).toBe(true)
    expect(kycComplete(null)).toBe(false)
  })
  it('asks for a review on PEP or sanctions hits and high risk', () => {
    expect(kycNeedsReview(ticked([], { pepMatch: true }))).toBe(true)
    expect(kycNeedsReview(ticked([], { sanctionsMatch: true }))).toBe(true)
    expect(kycNeedsReview(ticked([], { riskLevel: 'high' }))).toBe(true)
    expect(kycNeedsReview(ticked([], { riskLevel: 'medium' }))).toBe(false)
  })
})

describe('reports', () => {
  it('starts periods at Dubai midnight', () => {
    expect(periodStart('month', NOW)?.toISOString()).toBe('2026-11-30T20:00:00.000Z')
    expect(periodStart('quarter', NOW)?.toISOString()).toBe('2026-09-30T20:00:00.000Z')
    expect(periodStart('year', NOW)?.toISOString()).toBe('2025-12-31T20:00:00.000Z')
    expect(periodStart('30d', NOW)?.toISOString()).toBe('2026-11-10T20:00:00.000Z')
    expect(periodStart('all', NOW)).toBeNull()
  })

  it('keeps leads created in the period', () => {
    const leads = [lead(), lead({ id: 'old', createdAtISO: '2026-10-01T00:00:00Z' })]
    expect(leadsInPeriod(leads, periodStart('month', NOW)).map((l) => l.id)).toEqual(['L1'])
    expect(leadsInPeriod(leads, null)).toHaveLength(2)
  })

  it('builds the funnel from how far each lead got', () => {
    const steps = funnel([lead({ stage: 'Won' }), lead({ stage: 'Viewing' }), lead({ stage: 'Lost' }), lead({ stage: 'New' })])
    expect(steps.map((s) => [s.stage, s.count])).toEqual([
      ['New', 4],
      ['Contacted', 2],
      ['Qualified', 2],
      ['Viewing', 2],
      ['Negotiation', 1],
      ['Won', 1],
    ])
    expect(steps[5].pct).toBe(25)
  })

  it('compares lead sources, including commission earned', () => {
    const leads = [
      lead({ id: 'b1', stage: 'Won' }),
      lead({ id: 'b2', stage: 'Qualified' }),
      lead({ id: 'm1', source: 'Meta Ads', stage: 'Lost' }),
    ]
    const viewings = [{ leadId: 'b2', status: 'completed' } as ViewingItem]
    const rows = sourcePerformance(leads, viewings, [deal({ leadId: 'b1', stage: 'completed', commissionAED: 50_000 })])
    expect(rows[0]).toEqual({ source: 'Bayut', leads: 2, qualified: 2, withViewing: 1, won: 1, conversionPct: 50, commissionAED: 50_000 })
    expect(rows[1]).toMatchObject({ source: 'Meta Ads', leads: 1, won: 0, conversionPct: 0 })
  })

  it('measures speed to lead', () => {
    const at = (minutes: number) => new Date(Date.parse('2026-12-08T06:00:00Z') + minutes * 60000).toISOString()
    const stats = responseStats([
      lead({ firstContactISO: at(5) }),
      lead({ firstContactISO: at(45) }),
      lead({ firstContactISO: at(300) }),
      lead({ firstContactISO: null }),
    ])
    expect(stats).toEqual({ contacted: 3, notContacted: 1, medianMinutes: 45, within15Pct: 33, within60Pct: 67, within24hPct: 100 })
  })

  it('summarises each agent', () => {
    const rows = agentPerformance(
      [lead({ stage: 'Won', firstContactISO: '2026-12-08T06:10:00Z' }), lead({ id: 'L2' }), lead({ id: 'L3', agentId: null })],
      [{ agentId: 'a1', agentName: 'Sam', status: 'completed', scheduledAt: '2026-12-09T06:00:00Z' } as ViewingItem],
      [deal({ stage: 'completed', closedAt: '2026-12-09T06:00:00Z' })],
      periodStart('month', NOW),
    )
    expect(rows).toEqual([
      { agentId: 'a1', agentName: 'Sam', leads: 2, contactedPct: 50, medianResponseMinutes: 10, viewingsDone: 1, won: 1, commissionAED: 40_000 },
    ])
  })

  it('counts lost reasons and formats durations', () => {
    expect(lostReasons([lead({ stage: 'Lost', lostReason: 'Budget' }), lead({ stage: 'Lost', lostReason: 'Budget' }), lead({ stage: 'Lost' })])).toEqual([
      { reason: 'Budget', count: 2 },
      { reason: 'No reason given', count: 1 },
    ])
    expect([formatMinutes(null), formatMinutes(8), formatMinutes(125), formatMinutes(120), formatMinutes(3 * 24 * 60)]).toEqual([
      '—',
      '8 min',
      '2 h 5 min',
      '2 h',
      '3 days',
    ])
  })
})

describe('add to calendar', () => {
  const event = {
    uid: 'v1',
    title: 'Viewing: Marina Vista, Tower 2; unit 1204',
    start: new Date('2026-12-11T07:00:00Z'),
    location: 'Dubai Marina',
    details: 'Client: Priya\nBring the brochure',
  }
  it('makes a Google Calendar link in Dubai time', () => {
    const url = new URL(googleCalendarUrl(event))
    expect(url.searchParams.get('dates')).toBe('20261211T070000Z/20261211T080000Z')
    expect(url.searchParams.get('text')).toBe(event.title)
    expect(url.searchParams.get('ctz')).toBe('Asia/Dubai')
  })
  it('makes a valid .ics file with escaped text and a reminder', () => {
    const ics = icsFile(event, NOW)
    expect(ics).toContain('DTSTART:20261211T070000Z\r\n')
    expect(ics).toContain('SUMMARY:Viewing: Marina Vista\\, Tower 2\\; unit 1204\r\n')
    expect(ics).toContain('DESCRIPTION:Client: Priya\\nBring the brochure\r\n')
    expect(ics).toContain('TRIGGER:-PT1H')
    expect(ics.split('\r\n').every((line) => line.length <= 75)).toBe(true)
  })
})
