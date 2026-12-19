// Agent payouts and statements, the calendar feed format, the lead window,
// authenticator codes (TOTP) and the two-step sign-in helpers.

import { describe, expect, it } from 'vitest'
import { fold, icsCalendar, icsFile, viewingCalendarEvent } from '@/lib/calendar'
import type { DealItem } from '@/lib/crm-types'
import { agentOwed, agentPaid, agentPayable, payoutLimit, payoutsByAgent, payoutStatement } from '@/lib/deals'
import { closedWindowStart, periodNeedsOlderLeads, RECENT_CLOSED_DAYS } from '@/lib/lead-window'
import {
  hashRecoveryCode,
  looksLikeRecoveryCode,
  mfaCookieFor,
  mfaCookieValid,
  mfaStateFor,
  newRecoveryCodes,
  openSecret,
  sealSecret,
} from '@/lib/mfa'
import { base32Decode, base32Encode, checkTotp, otpauthUrl, totpAt, totpStep } from '@/lib/totp'
import type { DbUser } from '@/db/schema'

const deal = (over: Partial<DealItem> = {}): DealItem => ({
  id: 'D1',
  leadId: 'L1',
  leadName: 'Priya Sharma',
  propertyId: null,
  propertyTitle: '',
  title: 'Marina Vista 1204',
  dealType: 'secondary',
  stage: 'completed',
  priceAED: 2_000_000,
  commissionPct: 2,
  commissionAED: 40_000,
  agentSharePct: 50,
  commissionReceivedAED: 40_000,
  paymentMethod: 'bank-transfer',
  cashAmountAED: null,
  amlReportRef: '',
  agentId: 'a1',
  agentName: 'Sam',
  teamId: 't1',
  expectedCloseAt: null,
  closedAt: '2026-11-20T06:00:00Z',
  cancelReason: '',
  notes: '',
  createdAt: '2026-10-01T06:00:00Z',
  payments: [],
  payouts: [],
  kycComplete: true,
  ...over,
})
const payout = (amountAED: number, paidAt: string, reference = '') => ({ id: `p-${paidAt}`, amountAED, paidAt, reference, recordedBy: 'Vishwa' })

describe('agent payouts', () => {
  it('pays the agent their share of the commission received, less what was paid', () => {
    const half = deal({ commissionReceivedAED: 20_000, payouts: [payout(4_000, '2026-12-01T06:00:00Z')] })
    expect(agentPayable(half)).toBe(10_000) // 50% of the 20,000 received
    expect(agentPaid(half)).toBe(4_000)
    expect(agentOwed(half)).toBe(6_000)
    // An advance may run ahead of what was received, up to the full 20,000 share.
    expect(payoutLimit(half)).toBe(16_000)
  })

  it('owes nothing on a cancelled deal and allows no payout', () => {
    const cancelled = deal({ stage: 'cancelled' })
    expect(agentPayable(cancelled)).toBe(0)
    expect(agentOwed(cancelled)).toBe(0)
    expect(payoutLimit(cancelled)).toBe(0)
  })

  it('never owes a negative amount after an advance', () => {
    const advanced = deal({ commissionReceivedAED: 0, payouts: [payout(5_000, '2026-12-01T06:00:00Z')] })
    expect(agentOwed(advanced)).toBe(0)
    expect(payoutLimit(advanced)).toBe(15_000)
  })

  it('totals per agent, most owed first', () => {
    const rows = payoutsByAgent([
      deal({ id: 'D1', agentId: 'a1', agentName: 'Sam', payouts: [payout(20_000, '2026-12-02T06:00:00Z')] }),
      deal({ id: 'D2', agentId: 'a2', agentName: 'Lina', commissionReceivedAED: 10_000 }),
      deal({ id: 'D3', agentId: 'a3', agentName: 'Omar', stage: 'contract', commissionReceivedAED: 0 }),
    ])
    expect(rows.map((row) => [row.agentName, row.payable, row.paid, row.owed])).toEqual([
      ['Lina', 5_000, 0, 5_000],
      ['Sam', 20_000, 20_000, 0],
    ])
    expect(rows[1].lastPaidAt).toBe('2026-12-02T06:00:00Z')
  })

  it('makes a monthly statement in Dubai time, with what is still owed', () => {
    const deals = [
      deal({
        id: 'D1',
        payouts: [
          // 30 Nov 23:30 UTC is 1 Dec 03:30 in Dubai: December.
          payout(3_000, '2026-11-30T23:30:00Z', 'TRF-1'),
          payout(2_000, '2026-11-15T06:00:00Z', 'TRF-0'),
        ],
      }),
      deal({ id: 'D2', title: 'JVC Villa 7', leadName: 'Omar', commissionReceivedAED: 8_000 }),
      deal({ id: 'D3', agentId: 'other', payouts: [payout(9_000, '2026-12-05T06:00:00Z')] }),
    ]
    const december = payoutStatement(deals, 'a1', '2026-12')
    expect(december.paid.map((row) => row.reference)).toEqual(['TRF-1'])
    expect(december.paidTotal).toBe(3_000)
    expect(december.owed.map((row) => [row.dealTitle, row.owed])).toEqual([
      ['Marina Vista 1204', 15_000],
      ['JVC Villa 7', 4_000],
    ])
    expect(december.owedTotal).toBe(19_000)
    expect(payoutStatement(deals, 'a1', '2026-11').paidTotal).toBe(2_000)
  })
})

describe('calendar feed', () => {
  const viewing = {
    id: 'v1',
    leadName: 'Priya Sharma',
    propertyTitle: 'Marina Vista T2',
    location: 'Marina Vista T2, Dubai Marina',
    scheduledAt: '2026-12-20T07:00:00Z',
    status: 'scheduled',
  }

  it('shows names, times and places only', () => {
    const event = viewingCalendarEvent(viewing)
    expect(event.title).toBe('Viewing: Marina Vista T2 (Priya Sharma)')
    expect(event.uid).toBe('viewing-v1')
    expect(event.details).not.toMatch(/budget|note/i)
  })

  it('marks cancelled viewings so calendars remove them', () => {
    const ics = icsCalendar([viewingCalendarEvent({ ...viewing, status: 'cancelled' })], 'Svish Realty viewings', new Date('2026-12-19T00:00:00Z'))
    expect(ics).toContain('STATUS:CANCELLED\r\n')
    expect(ics).toContain('SUMMARY:Cancelled: Viewing: Marina Vista T2 (Priya Sharma)\r\n')
    expect(ics).not.toContain('BEGIN:VALARM') // no reminder for a cancelled viewing
  })

  it('is a subscription calendar with every viewing', () => {
    const ics = icsCalendar(
      [viewingCalendarEvent(viewing), viewingCalendarEvent({ ...viewing, id: 'v2', status: 'completed' })],
      'Svish Realty viewings',
      new Date('2026-12-19T00:00:00Z'),
    )
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(ics).toContain('X-WR-CALNAME:Svish Realty viewings\r\n')
    expect(ics).toContain('REFRESH-INTERVAL;VALUE=DURATION:PT1H\r\n')
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2)
    expect(ics).toContain('DTSTART:20261220T070000Z\r\n')
  })

  it('folds long lines at 75 bytes without splitting a character', () => {
    const line = `SUMMARY:${'مرحبا بكم في دبي '.repeat(8)}`
    const folded = fold(line)
    const encoder = new TextEncoder()
    for (const part of folded.split('\r\n')) expect(encoder.encode(part).length).toBeLessThanOrEqual(75)
    expect(folded.split('\r\n').map((part, index) => (index ? part.slice(1) : part)).join('')).toBe(line)
    expect(folded).not.toContain('�')
  })

  it('keeps the single-viewing .ics download working', () => {
    const ics = icsFile(viewingCalendarEvent(viewing), new Date('2026-12-19T00:00:00Z'))
    expect(ics).toContain('STATUS:CONFIRMED\r\n')
    expect(ics).toContain('TRIGGER:-PT1H')
  })
})

describe('lead window', () => {
  const now = new Date('2026-12-19T08:00:00Z')
  it('keeps closed leads from the last 100 days', () => {
    expect(RECENT_CLOSED_DAYS).toBe(100)
    expect(closedWindowStart(now).toISOString()).toBe('2026-09-10T08:00:00.000Z')
  })
  it('fetches older leads only for periods reaching past the window', () => {
    expect(periodNeedsOlderLeads(new Date('2026-12-01T00:00:00Z'), now)).toBe(false) // this month
    expect(periodNeedsOlderLeads(new Date('2026-10-01T00:00:00Z'), now)).toBe(false) // this quarter
    expect(periodNeedsOlderLeads(new Date('2026-01-01T00:00:00Z'), now)).toBe(true) // this year
    expect(periodNeedsOlderLeads(null, now)).toBe(true) // all time
  })
})

describe('authenticator codes (TOTP)', () => {
  // RFC 6238 test secret "12345678901234567890" (SHA-1), last 6 digits of the published codes.
  const rfcSecret = base32Encode(Buffer.from('12345678901234567890'))
  it('matches the RFC 6238 test values', () => {
    expect(rfcSecret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
    expect(totpAt(rfcSecret, totpStep(59_000))).toBe('287082')
    expect(totpAt(rfcSecret, totpStep(1_111_111_109_000))).toBe('081804')
    expect(totpAt(rfcSecret, totpStep(1_234_567_890_000))).toBe('005924')
    expect(totpAt(rfcSecret, totpStep(2_000_000_000_000))).toBe('279037')
  })
  it('round-trips base32', () => {
    const bytes = Buffer.from([0, 1, 2, 250, 255, 17, 99])
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes)
  })
  it('accepts one step of clock drift, and each code only once', () => {
    const now = 1_766_000_000_000
    const step = totpStep(now)
    expect(checkTotp(rfcSecret, totpAt(rfcSecret, step), now)).toBe(step)
    expect(checkTotp(rfcSecret, totpAt(rfcSecret, step - 1), now)).toBe(step - 1)
    expect(checkTotp(rfcSecret, totpAt(rfcSecret, step + 1), now)).toBe(step + 1)
    expect(checkTotp(rfcSecret, totpAt(rfcSecret, step - 2), now)).toBeNull()
    expect(checkTotp(rfcSecret, totpAt(rfcSecret, step), now, step)).toBeNull() // already used
    expect(checkTotp(rfcSecret, '12345', now)).toBeNull()
  })
  it('makes the link authenticator apps read', () => {
    const url = new URL(otpauthUrl('ABC', 'admin@example.com'))
    expect(url.protocol).toBe('otpauth:')
    expect(url.searchParams.get('secret')).toBe('ABC')
    expect(url.searchParams.get('digits')).toBe('6')
  })
})

describe('two-step sign-in helpers', () => {
  process.env.MFA_SECRET_KEY = 'unit-test-key-that-is-long-enough-1234567890'
  const admin = { id: 'u1', role: 'admin', mfaEnabledAt: new Date() } as DbUser

  it('encrypts the authenticator secret and reads it back', () => {
    const sealed = sealSecret('JBSWY3DPEHPK3PXP')
    expect(sealed.startsWith('v1.')).toBe(true)
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP')
    expect(openSecret(sealed)).toBe('JBSWY3DPEHPK3PXP')
    expect(openSecret(`${sealed.slice(0, -2)}xx`)).toBeNull() // tampered
  })

  it('ties the code cookie to one person and one session', () => {
    const cookie = mfaCookieFor('u1', 'session-a', 3600)
    expect(mfaCookieValid(cookie, 'u1', 'session-a')).toBe(true)
    expect(mfaCookieValid(cookie, 'u2', 'session-a')).toBe(false)
    expect(mfaCookieValid(cookie, 'u1', 'session-b')).toBe(false)
    expect(mfaCookieValid(`${cookie.split('.')[0]}.forged`, 'u1', 'session-a')).toBe(false)
    expect(mfaCookieValid(mfaCookieFor('u1', 'session-a', -1), 'u1', 'session-a')).toBe(false) // expired
  })

  it('asks admins only, and set-up before the first code', () => {
    expect(mfaStateFor({ ...admin, role: 'manager' }, 's', undefined)).toBe('ok')
    expect(mfaStateFor({ ...admin, mfaEnabledAt: null }, 's', undefined)).toBe('setup')
    expect(mfaStateFor(admin, 's', undefined)).toBe('verify')
    expect(mfaStateFor(admin, 's', mfaCookieFor('u1', 's', 60))).toBe('ok')
  })

  it('makes ten distinct one-time recovery codes', () => {
    const { codes, hashes } = newRecoveryCodes()
    expect(codes).toHaveLength(10)
    expect(new Set(codes).size).toBe(10)
    expect(codes.every((code) => /^[a-z2-9]{4}-[a-z2-9]{4}$/.test(code) && looksLikeRecoveryCode(code))).toBe(true)
    expect(hashes[0]).toBe(hashRecoveryCode(codes[0].toUpperCase().replace('-', ' ')))
  })
})
