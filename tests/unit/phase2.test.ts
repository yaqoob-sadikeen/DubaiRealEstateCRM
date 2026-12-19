import { describe, expect, it } from 'vitest'
import type { Lead } from '@/data/mockData'
import { buildAlerts, calendarItems, dashboardStats } from '@/lib/crm-insights'
import type { PropertyItem, ViewingItem } from '@/lib/crm-types'
import { bedroomWish, matchLeadsForProperty, matchPropertiesForLead, scoreMatch } from '@/lib/matching'
import { phoneKey } from '@/lib/phone'
import { DEFAULT_TEMPLATES, fillTemplate, whatsappUrl } from '@/lib/templates'

const NOW = new Date('2026-12-10T08:00:00Z') // Thursday, 12:00 Dubai

const lead = (over: Partial<Lead> = {}): Lead => ({
  id: 'L1',
  name: 'Priya Sharma',
  nationality: 'India',
  flag: '',
  phone: '+971 50 123 4567',
  email: '',
  source: 'Bayut',
  stage: 'Qualified',
  budget: 2_500_000,
  currency: 'AED',
  purpose: 'Investment',
  agent: 'Sam',
  agentId: 'a1',
  nextFollowUp: '',
  lastContacted: '',
  residence: 'UAE',
  language: 'English',
  area: 'Dubai Marina, JLT',
  bedrooms: '2 BR',
  financing: 'Cash',
  goldenVisa: false,
  overdue: false,
  sourceDetail: '',
  ...over,
})

const property = (over: Partial<PropertyItem> = {}): PropertyItem => ({
  id: 'P1',
  title: 'Marina Vista 2BR',
  developer: 'Emaar',
  project: '',
  area: 'Dubai Marina',
  propertyType: 'apartment',
  bedrooms: 2,
  bathrooms: 2,
  sizeSqft: 1148,
  priceAED: 2_400_000,
  market: 'ready',
  status: 'available',
  handover: '',
  paymentPlan: '',
  permitNumber: '',
  description: '',
  publishPropertyFinder: false,
  publishBayut: false,
  createdById: null,
  createdBy: '',
  photos: [],
  ...over,
})

describe('phone key (duplicate detection)', () => {
  it('matches the same UAE number written in different ways', () => {
    const forms = ['+971 50 123 4567', '050 123 4567', '00971501234567', '(+971) 50-123-4567']
    expect(new Set(forms.map(phoneKey))).toEqual(new Set(['501234567']))
  })
  it('ignores numbers that are too short to compare', () => {
    expect(phoneKey('123')).toBeNull()
    expect(phoneKey('')).toBeNull()
    expect(phoneKey(undefined)).toBeNull()
  })
})

describe('property matching', () => {
  it('reads bedroom wishes', () => {
    expect(bedroomWish('Studio')).toEqual({ min: 0, max: 0 })
    expect(bedroomWish('2 BR')).toEqual({ min: 2, max: 2 })
    expect(bedroomWish('5+ BR')).toEqual({ min: 5, max: 99 })
    expect(bedroomWish('Not specified')).toBeNull()
  })

  it('matches on budget, bedrooms and area, with reasons', () => {
    const match = scoreMatch(lead(), property())
    expect(match?.reasons).toEqual(['Within budget', '2 BR', 'Dubai Marina'])
  })

  it('allows up to 10% over budget but no more', () => {
    expect(scoreMatch(lead(), property({ priceAED: 2_740_000 }))?.reasons[0]).toBe('Slightly over budget')
    expect(scoreMatch(lead(), property({ priceAED: 2_800_000 }))).toBeNull()
  })

  it('converts the lead’s budget to AED before comparing', () => {
    // 700k USD ≈ 2.57M AED, so a 2.4M AED flat fits.
    expect(scoreMatch(lead({ budget: 700_000, currency: 'USD' }), property())).not.toBeNull()
  })

  it('excludes unavailable properties and wrong bedrooms or type', () => {
    expect(scoreMatch(lead(), property({ status: 'reserved' }))).toBeNull()
    expect(scoreMatch(lead(), property({ bedrooms: 3 }))).toBeNull()
    expect(scoreMatch(lead({ bedrooms: 'Villa / townhouse' }), property())).toBeNull()
  })

  it('ranks properties in the preferred area first', () => {
    const elsewhere = property({ id: 'P2', area: 'Business Bay', priceAED: 2_500_000 })
    const inMarina = property({ id: 'P3', priceAED: 2_000_000 })
    expect(matchPropertiesForLead(lead(), [elsewhere, inMarina]).map((m) => m.item.id)).toEqual(['P3', 'P2'])
  })

  it('does not match a lead with no wishes to every property', () => {
    const blank = lead({ budget: 0, budgetMin: undefined, bedrooms: '', area: '' })
    expect(scoreMatch(blank, property())).toBeNull()
    expect(scoreMatch(lead({ budget: 0, bedrooms: '' }), property())?.reasons).toEqual(['Dubai Marina'])
    expect(scoreMatch(lead({ budget: 0, bedrooms: '', area: 'JLT' }), property())).toBeNull()
  })

  it('finds open leads for a property, skipping closed ones', () => {
    const leads = [lead({ id: 'open' }), lead({ id: 'won', stage: 'Won' })]
    expect(matchLeadsForProperty(property(), leads).map((m) => m.item.id)).toEqual(['open'])
  })
})

describe('WhatsApp templates', () => {
  it('fills placeholders and removes unknown ones cleanly', () => {
    expect(fillTemplate('Hi {client}, welcome {nothing}! – {agent}', { client: 'Priya', agent: 'Sam' })).toBe(
      'Hi Priya, welcome! – Sam',
    )
  })
  it('ships useful defaults', () => {
    expect(DEFAULT_TEMPLATES.map((t) => t.name)).toContain('Viewing confirmation')
  })
  it('builds wa.me links with the message', () => {
    expect(whatsappUrl('+971 50 123 4567', 'Hi there')).toBe('https://wa.me/971501234567?text=Hi%20there')
    expect(whatsappUrl('00971501234567', '')).toBe('https://wa.me/971501234567')
  })
})

describe('viewings in dashboard, reminders and calendar', () => {
  const viewing = (over: Partial<ViewingItem>): ViewingItem => ({
    id: 'V1',
    leadId: 'L1',
    leadName: 'Priya',
    propertyId: null,
    propertyTitle: 'Marina Vista',
    location: '',
    scheduledAt: NOW.toISOString(),
    agentId: 'a1',
    agentName: 'Sam',
    status: 'scheduled',
    outcome: '',
    ...over,
  })
  const later = viewing({ id: 'later', scheduledAt: new Date(NOW.getTime() + 3 * 3_600_000).toISOString() })
  const past = viewing({ id: 'past', scheduledAt: new Date(NOW.getTime() - 24 * 3_600_000).toISOString() })
  const cancelled = viewing({ id: 'cancelled', status: 'cancelled', scheduledAt: later.scheduledAt })

  it('counts this week’s and today’s viewings, ignoring cancelled ones', () => {
    const stats = dashboardStats([], NOW, [later, past, cancelled])
    expect(stats.viewingsThisWeek).toBe(2)
    expect(stats.viewingsToday).toBe(1)
  })

  it('reminds about today’s viewings and asks for results of past ones', () => {
    const kinds = buildAlerts([], [], NOW, [later, past, cancelled]).map((a) => a.kind)
    expect(kinds).toEqual(['viewing-result', 'viewing-today'])
  })

  it('shows viewings on the calendar', () => {
    expect(calendarItems([], [], [later, cancelled]).map((i) => i.kind)).toEqual(['viewing'])
  })
})
