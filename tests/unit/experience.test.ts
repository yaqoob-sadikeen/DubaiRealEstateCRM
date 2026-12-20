// Unit tests for the experience round: quiet hours, @mentions, automatic
// follow-ups, moving overdue items, the calculator, the PDF writer and brochure,
// text size, voice notes and System health.

import { describe, expect, it } from 'vitest'
import { brochureFacts, brochureFileName, brochurePdf } from '@/lib/brochure'
import type { PropertyItem } from '@/lib/crm-types'
import { buildAlerts } from '@/lib/crm-insights'
import {
  cleanSequence,
  DEFAULT_SEQUENCE,
  dueStep,
  reminderTitle,
  sequenceLine,
  sequenceState,
  STOPPED,
  withinSendingHours,
  type FollowUpSequence,
} from '@/lib/follow-up-sequence'
import {
  activeMention,
  filterMentionable,
  insertMention,
  mentionCandidates,
  mentionedIn,
  mentionExcerpt,
  noteParts,
} from '@/lib/mentions'
import {
  calculateMortgage,
  calculatorText,
  maxLoanToValue,
  monthlyPayment,
  planAmounts,
  planFromText,
  purchaseFees,
} from '@/lib/mortgage'
import {
  inQuietHours,
  messages,
  parseOpenTarget,
  quietHoursLabel,
  resolveQuietHours,
  securityUrl,
} from '@/lib/notifications'
import { clampLines, jpegSize, PdfDocument, textWidth, wrapText } from '@/lib/pdf'
import { movedMessage, ownOverdue, tomorrowSameTime } from '@/lib/reschedule'
import { appendSpoken } from '@/lib/speech'
import {
  ago,
  backupCheck,
  healthHeadline,
  portalCheck,
  schedulerCheck,
  serviceCheck,
  sortChecks,
  storageCheck,
} from '@/lib/system-health'
import { cleanTextSize, TEXT_SIZE_SCRIPT, textSizeName } from '@/lib/text-size'

/** A moment given in Dubai time (UTC+4). */
const dubai = (local: string) => new Date(`${local}+04:00`)

describe('quiet hours', () => {
  const night = { on: true, from: '22:00', to: '07:00', daysOff: [] }
  it('pauses overnight, across midnight, in Dubai time', () => {
    expect(inQuietHours(night, dubai('2026-12-21T23:30:00'))).toBe(true)
    expect(inQuietHours(night, dubai('2026-12-21T06:59:00'))).toBe(true)
    expect(inQuietHours(night, dubai('2026-12-21T07:00:00'))).toBe(false)
    expect(inQuietHours(night, dubai('2026-12-21T21:59:00'))).toBe(false)
  })
  it('pauses all day on a day off and does nothing when off', () => {
    // 25 Dec 2026 is a Friday (5).
    expect(inQuietHours({ ...night, daysOff: [5] }, dubai('2026-12-25T12:00:00'))).toBe(true)
    expect(inQuietHours({ ...night, daysOff: [5] }, dubai('2026-12-24T12:00:00'))).toBe(false)
    expect(inQuietHours({ ...night, on: false, daysOff: [5] }, dubai('2026-12-25T23:00:00'))).toBe(false)
    expect(inQuietHours(null, dubai('2026-12-25T23:00:00'))).toBe(false)
  })
  it('handles a daytime window and cleans what is stored', () => {
    expect(inQuietHours({ on: true, from: '13:00', to: '15:00', daysOff: [] }, dubai('2026-12-21T14:00:00'))).toBe(true)
    expect(resolveQuietHours({ on: true, from: '25:00', to: 'x', daysOff: [9, 1, 1, -2, 'a'] })).toEqual({
      on: true,
      from: '22:00',
      to: '07:00',
      daysOff: [1],
    })
    expect(quietHoursLabel({ on: true, from: '22:00', to: '07:00', daysOff: [5, 6] })).toBe(
      '10:00 PM to 7:00 AM · and all day Friday and Saturday',
    )
    expect(quietHoursLabel(null)).toBe('Off')
  })
})

describe('notification wording and links', () => {
  it('never puts the note in a mention notification', () => {
    const push = messages.mention({ id: 'lead-1', name: 'Priya Sharma' }, 'Sara Ali')
    expect(push).toEqual({ title: 'Sara Ali mentioned you', body: 'In a note on Priya Sharma', url: '/?lead=lead-1', tag: 'mention-lead-1' })
  })
  it('links a new sign-in to Settings → Security with that device', () => {
    const push = messages.newSignIn({ id: 'abc-123', device: 'Chrome on Windows', at: dubai('2026-12-20T14:05:00') }, dubai('2026-12-20T14:06:00'))
    expect(push.url).toBe('/?open=security&session=abc-123')
    expect(push.body).toContain('Chrome on Windows')
    expect(parseOpenTarget(securityUrl('abc-123'))).toEqual({ security: { sessionId: 'abc-123' } })
    expect(parseOpenTarget('/?open=security&session=<script>')).toEqual({ security: { sessionId: null } })
  })
})

describe('@mentions', () => {
  const members = [
    { id: 'a1', name: 'Admin Person', role: 'Admin', teamId: null },
    { id: 'm1', name: 'Sara', role: 'Manager', teamId: 't1' },
    { id: 'm2', name: 'Sara Ali', role: 'Manager', teamId: 't2' },
    { id: 'g1', name: 'Leila Haddad', role: 'Agent', teamId: 't1' },
    { id: 'g2', name: 'Omar Khan', role: 'Agent', teamId: 't1' },
    { id: 'g3', name: 'Old Agent', role: 'Agent', teamId: 't1', active: false },
  ]
  it('offers only people who can open the lead, never the writer', () => {
    const names = mentionCandidates(members, { teamId: 't1', agentId: 'g1' }, 'g2').map((member) => member.name)
    expect(names).toEqual(['Admin Person', 'Leila Haddad', 'Sara'])
  })
  it('finds mentioned colleagues, and "@Sara Ali" is not "@Sara"', () => {
    expect(mentionedIn('@Leila call him before 5', members)).toEqual([])
    expect(mentionedIn('@leila haddad call him before 5', members).map((m) => m.id)).toEqual(['g1'])
    expect(mentionedIn('Ask @Sara Ali, then @Sara.', members).map((m) => m.id)).toEqual(['m1', 'm2'])
    expect(mentionedIn('Ask @Sara Ali about it', members).map((m) => m.id)).toEqual(['m2'])
    expect(mentionedIn('email sara@svish.com', members)).toEqual([])
  })
  it('suggests while typing and inserts the full name', () => {
    expect(activeMention('Call @Le', 8)).toEqual({ start: 5, query: 'Le' })
    expect(activeMention('Call @Leila Ha', 14)).toEqual({ start: 5, query: 'Leila Ha' })
    expect(activeMention('mail@x', 6)).toBeNull()
    expect(activeMention('Hi @ ', 5)).toBeNull()
    expect(filterMentionable(members, 'ha').map((m) => m.name)).toEqual(['Leila Haddad'])
    expect(insertMention('Call @Le now', 5, 8, 'Leila Haddad')).toEqual({ text: 'Call @Leila Haddad now', caret: 19 })
  })
  it('splits a note for highlighting and makes short excerpts', () => {
    expect(noteParts('Hi @Sara Ali, see this', ['Sara', 'Sara Ali'])).toEqual([
      { text: 'Hi ', mention: false },
      { text: '@Sara Ali', mention: true },
      { text: ', see this', mention: false },
    ])
    expect(mentionExcerpt('a'.repeat(200)).length).toBe(140)
  })
  it('shows mentions first in the bell', () => {
    const alerts = buildAlerts([], [], new Date(), [], [], [
      { id: 'x', leadId: 'l1', leadName: 'Priya', by: 'Sara', excerpt: '@Leila call him', atISO: new Date().toISOString() },
    ])
    expect(alerts[0]).toMatchObject({ id: 'mention:x', kind: 'mention', title: 'Sara mentioned you', leadId: 'l1' })
  })
})

describe('automatic follow-ups', () => {
  const sequence: FollowUpSequence = { ...DEFAULT_SEQUENCE, since: '2026-12-01T00:00:00.000Z' }
  const first = dubai('2026-12-10T10:00:00')
  const lead = { stage: 'contacted', firstContact: first, lastReply: null }
  it('validates the steps', () => {
    expect(cleanSequence({ on: true, steps: [{ day: 7 }, { day: 2 }] })).toEqual({
      ok: true,
      sequence: {
        on: true,
        since: null,
        steps: [
          { id: 'day-2', day: 2, action: 'remind', templateId: null },
          { id: 'day-7', day: 7, action: 'remind', templateId: null },
        ],
      },
    })
    expect(cleanSequence({ steps: [{ day: 2 }, { day: 2 }] })).toEqual({ ok: false, error: 'Day 2 is used twice.' })
    expect(cleanSequence({ steps: [{ day: 0 }] }).ok).toBe(false)
    expect(cleanSequence({ steps: [{ day: 3, action: 'email' }] })).toEqual({ ok: false, error: 'Choose an email template for day 3.' })
    expect(cleanSequence({ on: true, steps: [] })).toMatchObject({ ok: true, sequence: { on: false } })
  })
  it('runs the right step, once, until the client replies', () => {
    expect(dueStep(sequence, lead, new Set(), dubai('2026-12-11T10:00:00'))).toBeNull()
    expect(dueStep(sequence, lead, new Set(), dubai('2026-12-12T10:00:00'))?.step.id).toBe('day-2')
    expect(dueStep(sequence, lead, new Set(['day-2']), dubai('2026-12-13T10:00:00'))).toBeNull()
    // After a long gap only the latest step runs; earlier ones are skipped.
    const late = dueStep(sequence, lead, new Set(), dubai('2026-12-18T10:00:00'))
    expect(late?.step.id).toBe('day-7')
    expect(late?.skipped.map((step) => step.id)).toEqual(['day-2'])
    expect(dueStep(sequence, { ...lead, lastReply: dubai('2026-12-11T09:00:00') }, new Set(), dubai('2026-12-18T10:00:00'))).toBeNull()
    expect(dueStep(sequence, { ...lead, stage: 'won' }, new Set(), dubai('2026-12-18T10:00:00'))).toBeNull()
    expect(dueStep(sequence, lead, new Set([STOPPED]), dubai('2026-12-18T10:00:00'))).toBeNull()
    expect(dueStep({ ...sequence, since: '2026-12-11T00:00:00.000Z' }, lead, new Set(), dubai('2026-12-18T10:00:00'))).toBeNull()
  })
  it('describes the state on the lead page', () => {
    const state = sequenceState(sequence, lead, new Set(['day-2']))
    expect(state).toMatchObject({ state: 'active', next: { day: 7 } })
    expect(sequenceLine(state, () => '17 Dec')).toBe('Automatic follow-up reminder 17 Dec (day 7) unless the client replies')
    expect(sequenceLine(sequenceState(sequence, lead, new Set([STOPPED])), () => '')).toBe('Automatic follow-ups stopped for this lead')
    expect(sequenceLine(sequenceState(sequence, { ...lead, firstContact: null }, new Set()), () => '')).toBeNull()
    expect(reminderTitle(sequence.steps[1], 'Priya')).toBe('Follow up with Priya: no reply 7 days after first contact')
  })
  it('sends only in working hours', () => {
    expect(withinSendingHours(dubai('2026-12-20T08:59:00'))).toBe(false)
    expect(withinSendingHours(dubai('2026-12-20T09:00:00'))).toBe(true)
    expect(withinSendingHours(dubai('2026-12-20T19:00:00'))).toBe(false)
  })
})

describe('move overdue to tomorrow', () => {
  const now = dubai('2026-12-20T18:00:00')
  it('keeps the Dubai time of day', () => {
    expect(tomorrowSameTime(dubai('2026-12-18T09:30:00').toISOString(), now)).toBe(dubai('2026-12-21T09:30:00').toISOString())
  })
  it('picks only the person’s own overdue items', () => {
    const tasks = [
      { id: 1, done: false, dueAt: dubai('2026-12-19T10:00:00').toISOString(), assigneeId: 'me' },
      { id: 2, done: true, dueAt: dubai('2026-12-19T10:00:00').toISOString(), assigneeId: 'me' },
      { id: 3, done: false, dueAt: dubai('2026-12-21T10:00:00').toISOString(), assigneeId: 'me' },
      { id: 4, done: false, dueAt: dubai('2026-12-19T10:00:00').toISOString(), assigneeId: 'other' },
    ]
    const leads = [
      { id: 'a', stage: 'Contacted', nextFollowUpISO: dubai('2026-12-20T09:00:00').toISOString(), agentId: 'me' },
      { id: 'b', stage: 'Won', nextFollowUpISO: dubai('2026-12-20T09:00:00').toISOString(), agentId: 'me' },
    ]
    expect(ownOverdue(tasks, leads, 'me', now)).toEqual({ taskIds: ['1'], leadIds: ['a'] })
    expect(movedMessage(1, 1)).toBe('1 task and 1 follow-up moved to tomorrow')
    expect(movedMessage(3, 0)).toBe('3 tasks moved to tomorrow')
  })
})

describe('mortgage and payment-plan calculator', () => {
  it('follows the UAE Central Bank loan limits', () => {
    expect(maxLoanToValue(2_000_000, 'resident', true, false)).toBe(80)
    expect(maxLoanToValue(6_000_000, 'resident', true, false)).toBe(70)
    expect(maxLoanToValue(2_000_000, 'national', true, false)).toBe(85)
    expect(maxLoanToValue(6_000_000, 'national', true, false)).toBe(75)
    expect(maxLoanToValue(2_000_000, 'resident', false, false)).toBe(60)
    expect(maxLoanToValue(2_000_000, 'national', true, true)).toBe(50)
  })
  it('works out the monthly payment, fees and cash needed', () => {
    expect(Math.round(monthlyPayment(1_000_000, 4, 25) * 100) / 100).toBe(5278.37)
    expect(monthlyPayment(120_000, 0, 10)).toBe(1000)
    const result = calculateMortgage({
      price: 2_000_000,
      downPct: 10,
      ratePct: 4,
      years: 30,
      buyer: 'resident',
      firstHome: true,
      offPlan: false,
      agencyPct: 2,
    })
    // 10% is below the 20% minimum, and 30 years above the 25-year maximum.
    expect(result).toMatchObject({ downPct: 20, downPayment: 400_000, loan: 1_600_000, years: 25 })
    expect(result.fees.find((fee) => fee.label.startsWith('DLD transfer'))?.amount).toBe(80_000)
    expect(result.fees.find((fee) => fee.label.startsWith('Mortgage registration'))?.amount).toBe(4290)
    expect(result.cashNeeded).toBe(400_000 + result.feesTotal)
    const offPlanFees = purchaseFees({ price: 1_000_000, downPct: 50, ratePct: 4, years: 25, buyer: 'resident', firstHome: true, offPlan: true, agencyPct: 0 }, 0)
    expect(offPlanFees.map((fee) => fee.label)).toEqual(['DLD transfer fee (4%)'])
  })
  it('turns a developer plan into amounts', () => {
    expect(planFromText('60/40')).toEqual([
      { label: 'On booking', pct: 10 },
      { label: 'During construction', pct: 50 },
      { label: 'On handover', pct: 40 },
    ])
    expect(planFromText('40/30/30').at(-1)).toEqual({ label: 'After handover', pct: 30 })
    expect(planFromText('flexible')).toEqual([
      { label: 'On booking', pct: 20 },
      { label: 'On handover', pct: 80 },
    ])
    const amounts = planAmounts(1_000_000, planFromText('60/40'))
    expect(amounts.complete).toBe(true)
    expect(amounts.rows.map((row) => row.amount)).toEqual([100_000, 500_000, 400_000])
    expect(planAmounts(1_000_000, [{ label: 'x', pct: 30 }]).complete).toBe(false)
  })
  it('writes a summary for the client', () => {
    const text = calculatorText({ title: 'Marina Vista', price: 1_000_000, plan: planFromText('60/40') })
    expect(text).toContain('Marina Vista: AED 1,000,000')
    expect(text).toContain('On handover (40%): AED 400,000')
    expect(text).toContain('Estimates only')
  })
})

/** Reads a built PDF as text (it is ASCII apart from image data). */
const pdfText = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1')

/** Checks every cross-reference offset points at its object. */
function checkXref(bytes: Uint8Array) {
  const text = pdfText(bytes)
  const start = Number(/startxref\n(\d+)\n%%EOF/.exec(text)?.[1])
  const table = text.slice(start)
  const [, , count] = /^xref\n(\d+) (\d+)\n/.exec(table) ?? []
  const offsets = [...table.matchAll(/(\d{10}) 00000 n /g)].map((match) => Number(match[1]))
  expect(offsets.length).toBe(Number(count) - 1)
  offsets.forEach((offset, index) => expect(text.slice(offset, offset + 12)).toMatch(new RegExp(`^${index + 1} 0 obj`)))
}

describe('PDF writer', () => {
  it('measures and wraps Helvetica text', () => {
    expect(textWidth('AAA', 10)).toBeCloseTo(20.01)
    expect(textWidth('AAA', 10, true)).toBeCloseTo(21.66)
    const lines = wrapText('The quick brown fox jumps over the lazy dog', 10, 80)
    expect(lines.length).toBeGreaterThan(1)
    lines.forEach((line) => expect(textWidth(line, 10)).toBeLessThanOrEqual(80))
    expect(clampLines(['one', 'two', 'three'], 2, 10, 200)).toEqual(['one', 'two…'])
  })
  it('builds a valid file with escaped text and images', () => {
    const doc = new PdfDocument({ title: 'Test (1)', creationDate: new Date('2026-12-20T10:00:00Z') })
    const page = doc.addPage()
    page.text(40, 40, 'Price (AED) \\ 1,000 · café – “quoted”', { size: 12 })
    const image = doc.addJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), 2, 2)
    page.image(image, 40, 60, 100, 100)
    const bytes = doc.build()
    const text = pdfText(bytes)
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    expect(text).toContain('(Price \\(AED\\) \\\\ 1,000 \\267 caf\\351 \\226 \\223quoted\\224) Tj')
    expect(text).toContain('/Subtype /Image /Width 2 /Height 2')
    expect(text).toContain('/XObject << /Im1 6 0 R >>')
    checkXref(bytes)
  })
  it('reads JPEG sizes', () => {
    const header = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03])
    expect(jpegSize(header)).toEqual({ width: 640, height: 480 })
    expect(jpegSize(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})

describe('property brochure', () => {
  const property: PropertyItem = {
    id: 'p1',
    title: 'Marina Vista (Tower 2)',
    developer: 'Emaar',
    project: 'Marina Vista',
    area: 'Dubai Marina',
    propertyType: 'apartment',
    bedrooms: 2,
    bathrooms: 2,
    sizeSqft: 1148,
    priceAED: 2_480_000,
    market: 'off-plan',
    status: 'available',
    handover: 'Q4 2027',
    paymentPlan: '80/20',
    permitNumber: '7112345678',
    description: 'Sea views. '.repeat(400),
    publishPropertyFinder: false,
    publishBayut: false,
    createdById: null,
    createdBy: 'Sara',
    photos: [],
  }
  it('lists the facts that have values and names the file', () => {
    expect(brochureFacts({ ...property, bathrooms: null, developer: '' }).map(([label]) => label)).toEqual([
      'Type',
      'Bedrooms',
      'Size',
      'Handover',
      'Payment plan',
      'Permit no.',
    ])
    expect(brochureFileName(property)).toBe('svish-realty-marina-vista-tower-2.pdf')
  })
  it('makes a one-page PDF with the price, permit and agent, and a long description cut to fit', () => {
    const jpeg = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: 10, height: 10 }
    const bytes = brochurePdf({
      property,
      agentName: 'Sara Ali',
      agentEmail: 'sara@svish.example',
      logo: jpeg,
      hero: jpeg,
      thumbs: [jpeg, jpeg, jpeg, jpeg],
      now: new Date('2026-12-20T10:00:00Z'),
    })
    const text = pdfText(bytes)
    expect(text).toContain('/Count 1')
    expect(text).toContain('(20 December 2026) Tj')
    expect(text).toContain('(AED 2,480,000) Tj')
    expect(text).toContain('(Permit no. 7112345678) Tj')
    expect(text).toContain('(Presented by Sara Ali, Svish Realty) Tj')
    expect(text).toContain('(Marina Vista \\(Tower 2\\)) Tj')
    // Logo + hero + three thumbnails (the fourth is left out).
    expect(text.match(/\/Subtype \/Image/g)?.length).toBe(5)
    // The description is cut with "…" (character 133, written \205 in the file).
    expect(text).toMatch(/\\205\) Tj/)
    checkXref(bytes)
  })
})

describe('text size, voice notes and system health', () => {
  it('keeps the text size between 90% and 150%', () => {
    expect(cleanTextSize('115')).toBe(115)
    expect(cleanTextSize(300)).toBe(150)
    expect(cleanTextSize(10)).toBe(90)
    expect(cleanTextSize('big')).toBe(100)
    expect(textSizeName(100)).toBe('Default')
    expect(textSizeName(150)).toBe('Largest')
    expect(TEXT_SIZE_SCRIPT).toContain("'--text-scale'")
  })
  it('adds spoken phrases to a note', () => {
    expect(appendSpoken('', 'called the client')).toBe('Called the client')
    expect(appendSpoken('Called.', 'he wants two beds')).toBe('Called. He wants two beds')
    expect(appendSpoken('Budget 2M', 'in the marina')).toBe('Budget 2M in the marina')
    expect(appendSpoken('Line one\n', 'next line')).toBe('Line one\nNext line')
    expect(appendSpoken('Same', '  ')).toBe('Same')
  })
  it('judges each service', () => {
    const now = new Date('2026-12-20T10:00:00Z')
    const minutes = (n: number) => new Date(now.getTime() - n * 60_000)
    const base = { id: 'email', name: 'Email', offSummary: 'Off', offFix: 'Set up', problemFix: 'Fix', now }
    expect(serviceCheck({ ...base, configured: false }).state).toBe('off')
    expect(serviceCheck({ ...base, configured: true }).summary).toBe('Set up, not used yet')
    expect(
      serviceCheck({ ...base, configured: true, record: { lastOkAt: minutes(30), lastErrorAt: minutes(5), lastError: 'Refused' } }),
    ).toMatchObject({ state: 'problem', summary: 'Failed 5 minutes ago: Refused', fix: 'Fix' })
    expect(
      serviceCheck({ ...base, configured: true, record: { lastOkAt: minutes(1), lastErrorAt: minutes(5), lastError: 'Refused' } }).state,
    ).toBe('ok')
    expect(schedulerCheck(minutes(1), true, now).state).toBe('ok')
    expect(schedulerCheck(minutes(9), true, now).state).toBe('problem')
    expect(schedulerCheck(null, true, now).state).toBe('problem')
    expect(backupCheck(null, '/backups', now).state).toBe('problem')
    expect(backupCheck(minutes(60 * 30), '/backups', now).state).toBe('warning')
    expect(backupCheck(minutes(60 * 5), '/backups', now).summary).toBe('Last backup 5 hours ago')
    expect(storageCheck({ writable: false, freeBytes: null, totalBytes: null }).state).toBe('problem')
    expect(storageCheck({ writable: true, freeBytes: 1024 ** 3, totalBytes: 100 * 1024 ** 3 }).state).toBe('warning')
    expect(storageCheck({ writable: true, freeBytes: 50 * 1024 ** 3, totalBytes: 100 * 1024 ** 3 }).summary).toBe(
      'Files can be saved · 50 GB free (50%)',
    )
    expect(portalCheck('Bayut', null, now).state).toBe('off')
    expect(portalCheck('Bayut', { lastReadAt: minutes(60 * 50), createdAt: minutes(60 * 100) }, now).state).toBe('warning')
    const sorted = sortChecks([
      { id: 'a', name: 'A', state: 'ok', summary: '' },
      { id: 'b', name: 'B', state: 'problem', summary: '' },
      { id: 'c', name: 'C', state: 'off', summary: '' },
    ])
    expect(sorted.map((check) => check.id)).toEqual(['b', 'a', 'c'])
    expect(healthHeadline(sorted)).toBe('1 needs attention')
    expect(ago(minutes(0.5), now)).toBe('just now')
  })
})
