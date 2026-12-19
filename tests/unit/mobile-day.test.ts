import { describe, expect, it } from 'vitest'
import type { Lead, TaskItem } from '@/data/mockData'
import type { ViewingItem } from '@/lib/crm-types'
import {
  callNotes,
  CALL_OUTCOMES,
  readPendingCall,
  rememberCall,
  setCallUser,
  shouldAskAboutCall,
  writePendingCall,
  type PendingCall,
} from '@/lib/call-log'
import { buildMyDay, daySummary } from '@/lib/my-day'
import { checkDigit, daysToExpiry, formatEmiratesId, parseMrz } from '@/lib/mrz'

const NOW = new Date('2026-12-10T08:00:00Z') // Thursday, 12:00 Dubai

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

const task = (over: Partial<TaskItem> = {}): TaskItem => ({
  id: 'T1',
  title: 'Send floor plans',
  lead: 'Priya Sharma',
  leadId: 'L1',
  assigneeId: 'a1',
  group: 'Today',
  due: '',
  dueAt: '2026-12-10T12:00:00Z',
  done: false,
  ...over,
})

const viewing = (over: Partial<ViewingItem> = {}): ViewingItem => ({
  id: 'V1',
  leadId: 'L1',
  leadName: 'Priya Sharma',
  propertyId: null,
  propertyTitle: 'Marina Vista 1204',
  location: 'Dubai Marina',
  scheduledAt: '2026-12-10T10:00:00Z',
  agentId: 'a1',
  agentName: 'Sam',
  status: 'scheduled',
  outcome: '',
  ...over,
})

// --- Call outcome ---------------------------------------------------------------

describe('call log', () => {
  const memory = () => {
    const store = new Map<string, string>()
    return {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    }
  }
  const call = (over: Partial<PendingCall> = {}): PendingCall => ({
    leadId: 'L1',
    name: 'Priya',
    phone: '+971',
    userId: 'a1',
    startedAt: NOW.getTime(),
    left: false,
    ...over,
  })

  it('writes the outcome first, then the note', () => {
    expect(callNotes('no-answer', '  ')).toBe('No answer')
    expect(callNotes('answered', ' Wants a 2-bed in JVC ')).toBe('Answered — Wants a 2-bed in JVC')
  })

  it('suggests a follow-up for each outcome', () => {
    expect(Object.fromEntries(CALL_OUTCOMES.map((o) => [o.key, o.followUp]))).toEqual({
      answered: 'In 3 days',
      'no-answer': 'Tomorrow',
      'call-back': 'Tomorrow',
      'wrong-number': 'No follow-up',
      offer: 'Tomorrow',
    })
  })

  it('remembers a call only for the person who made it, for two hours', () => {
    const storage = memory()
    writePendingCall(call(), storage)
    expect(readPendingCall('a1', NOW.getTime() + 60_000, storage)?.leadId).toBe('L1')
    expect(readPendingCall('someone-else', NOW.getTime() + 60_000, storage)).toBeNull()
    expect(readPendingCall('a1', NOW.getTime() + 2 * 60 * 60_000 + 1, storage)).toBeNull()
    writePendingCall(null, storage)
    expect(readPendingCall('a1', NOW.getTime(), storage)).toBeNull()
  })

  it('ignores broken stored data', () => {
    const storage = memory()
    storage.setItem('svish-pending-call', '{not json')
    expect(readPendingCall('a1', NOW.getTime(), storage)).toBeNull()
  })

  it('asks after the dialler opened, or when the app restarted after the tap', () => {
    expect(shouldAskAboutCall(call({ left: false }), 'returned')).toBe(false)
    expect(shouldAskAboutCall(call({ left: true }), 'returned')).toBe(true)
    expect(shouldAskAboutCall(call(), 'started', NOW.getTime() + 1000)).toBe(false)
    expect(shouldAskAboutCall(call(), 'started', NOW.getTime() + 60_000)).toBe(true)
    expect(shouldAskAboutCall(null, 'returned')).toBe(false)
  })

  it('does nothing until someone is signed in', () => {
    const store = new Map<string, string>()
    const original = globalThis.localStorage
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    })
    try {
      setCallUser(null)
      rememberCall({ id: 'L1', name: 'Priya', phone: '+971' })
      expect(store.size).toBe(0)
      setCallUser('a1')
      rememberCall({ id: 'L1', name: 'Priya', phone: '+971' })
      expect(JSON.parse(store.get('svish-pending-call')!)).toMatchObject({ leadId: 'L1', userId: 'a1', left: false })
    } finally {
      setCallUser(null)
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original })
    }
  })
})

// --- My day ---------------------------------------------------------------------

describe('my day', () => {
  const leads = [
    lead({ id: 'L1', name: 'Overdue Olga', nextFollowUpISO: '2026-12-09T06:00:00Z' }),
    lead({ id: 'L2', name: 'Later Today', nextFollowUpISO: '2026-12-10T11:00:00Z' }),
    lead({ id: 'L3', name: 'Tomorrow Tom', nextFollowUpISO: '2026-12-11T06:00:00Z' }),
    lead({ id: 'L4', name: 'Fresh Fatima', stage: 'New', lastContactedISO: null, createdAtISO: '2026-12-10T07:00:00Z' }),
    lead({ id: 'L5', name: 'Older New', stage: 'New', lastContactedISO: null, createdAtISO: '2026-12-09T07:00:00Z' }),
    lead({ id: 'L6', name: 'Called New', stage: 'New', lastContactedISO: null, firstContactISO: '2026-12-09T08:00:00Z' }),
    lead({ id: 'L7', name: 'Won Wendy', stage: 'Won', nextFollowUpISO: '2026-12-09T06:00:00Z' }),
    lead({ id: 'L8', name: 'Other Agent', agentId: 'a2', nextFollowUpISO: '2026-12-10T09:00:00Z' }),
    lead({ id: 'L9', name: 'New Scheduled', stage: 'New', lastContactedISO: null, nextFollowUpISO: '2026-12-10T13:00:00Z' }),
  ]
  const tasks = [
    task({ id: 'T1', dueAt: '2026-12-08T10:00:00Z' }),
    task({ id: 'T2', dueAt: '2026-12-10T12:00:00Z', leadId: null, lead: 'General' }),
    task({ id: 'T3', dueAt: '2026-12-10T12:00:00Z', done: true }),
    task({ id: 'T4', dueAt: '2026-12-10T12:00:00Z', assigneeId: 'a2' }),
  ]
  const viewings = [
    viewing({ id: 'V1', scheduledAt: '2026-12-10T10:00:00Z' }),
    viewing({ id: 'V2', scheduledAt: '2026-12-10T09:00:00Z', status: 'cancelled' }),
    viewing({ id: 'V3', scheduledAt: '2026-12-11T09:00:00Z' }),
  ]
  const mine = buildMyDay({ leads, tasks, viewings, userId: 'a1', everyone: false, now: NOW })

  it('lists overdue follow-ups and tasks, oldest first', () => {
    expect(mine.overdue.map((e) => e.id)).toEqual(['task:T1', 'followup:L1'])
  })

  it('lists today in time order: viewings, follow-ups and tasks still to come', () => {
    expect(mine.today.map((e) => e.id)).toEqual(['viewing:V1', 'followup:L2', 'task:T2', 'followup:L9'])
    expect(mine.today[0]).toMatchObject({ title: 'Overdue Olga', detail: 'Viewing · Marina Vista 1204', leadId: 'L1' })
    expect(mine.today[2]).toMatchObject({ detail: 'Task', leadId: null })
  })

  it('lists new leads nobody has contacted, newest first, without ones already scheduled', () => {
    expect(mine.newLeads.map((e) => e.title)).toEqual(['Fresh Fatima', 'Older New'])
  })

  it('shows only my own items unless "everyone" is chosen', () => {
    expect(mine.today.some((e) => e.id === 'followup:L8' || e.id === 'task:T4')).toBe(false)
    const all = buildMyDay({ leads, tasks, viewings, userId: 'a1', everyone: true, now: NOW })
    expect(all.today.map((e) => e.id)).toContain('followup:L8')
    expect(all.today.map((e) => e.id)).toContain('task:T4')
  })

  it('summarises the day', () => {
    expect(daySummary(mine)).toBe('1 viewing · 2 follow-ups · 1 task')
    expect(daySummary({ overdue: [], today: [], newLeads: [], cold: [] })).toBe('')
  })
})

// --- ID scan (MRZ) ---------------------------------------------------------------

describe('MRZ', () => {
  it('computes ICAO check digits', () => {
    expect(checkDigit('L898902C3')).toBe('6')
    expect(checkDigit('740812')).toBe('2')
    expect(checkDigit('120415')).toBe('9')
  })

  it('reads the ICAO passport specimen (TD3)', () => {
    const text = [
      'UTOPIA PASSPORT',
      'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
      'L898902C36UTO7408122F1204159ZE184226B<<<<<10',
    ].join('\n')
    expect(parseMrz(text, NOW)).toMatchObject({
      format: 'TD3',
      documentType: 'passport',
      idNumber: 'L898902C3',
      nationality: 'UTO',
      dateOfBirth: '1974-08-12',
      expiry: '2012-04-15',
      surname: 'ERIKSSON',
      givenNames: 'ANNA MARIA',
      sex: 'F',
      valid: true,
    })
  })

  it('reads the ICAO ID-card specimen (TD1)', () => {
    const text = ['I<UTOD231458907<<<<<<<<<<<<<<<', '7408122F1204159UTO<<<<<<<<<<<6', 'ERIKSSON<<ANNA<MARIA<<<<<<<<<<'].join('\n')
    expect(parseMrz(text, NOW)).toMatchObject({
      format: 'TD1',
      documentType: 'id-card',
      idNumber: 'D23145890',
      dateOfBirth: '1974-08-12',
      expiry: '2012-04-15',
      valid: true,
    })
  })

  it('reads an Emirates ID back and formats the 784 number', () => {
    const card = '123456789'
    const eid = '784199012345671'
    const l1 = `ILARE${card}${checkDigit(card)}${eid}`
    const l2body = `900315${checkDigit('900315')}M290101${checkDigit('290101')}IND<<<<<<<<<<<`
    const composite = checkDigit(`${card}${checkDigit(card)}${eid}900315${checkDigit('900315')}290101${checkDigit('290101')}<<<<<<<<<<<`)
    const text = [l1, `${l2body}${composite}`, 'SHARMA<<PRIYA<<<<<<<<<<<<<<<<<'].join('\n')
    expect(parseMrz(text, NOW)).toMatchObject({
      documentType: 'emirates-id',
      idNumber: '784-1990-1234567-1',
      nationality: 'IND',
      dateOfBirth: '1990-03-15',
      expiry: '2029-01-01',
      surname: 'SHARMA',
      givenNames: 'PRIYA',
      sex: 'M',
      valid: true,
    })
  })

  it('fixes OCR look-alikes and dropped filler, and flags bad check digits', () => {
    // O for 0 in the dates, « for <, spaces, and missing trailing <.
    const noisy = 'P<UTOERIKSSON<<ANNA<MARIA\nL898902C36UTO74O8122F12O4159ZE184226B«««««1O'
    expect(parseMrz(noisy, NOW)).toMatchObject({ dateOfBirth: '1974-08-12', expiry: '2012-04-15', valid: true })
    const wrong = 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204169ZE184226B<<<<<10'
    const result = parseMrz(wrong, NOW)!
    expect(result.checks.expiry).toBe(false)
    expect(result.valid).toBe(false)
  })

  it('reads real OCR output: "<" read as L or K, and one filler too many', () => {
    // What tesseract returned for a printed Emirates ID back.
    const ocr = ['ILARE1234567897784199012345671', '9003152F2901019IND<LLLLLLLLLLL9', 'SHARMAK<KPRIYALLLLLLLLLLLLLLLLL'].join('\n')
    expect(parseMrz(ocr, NOW)).toMatchObject({
      idNumber: '784-1990-1234567-1',
      nationality: 'IND',
      dateOfBirth: '1990-03-15',
      expiry: '2029-01-01',
      surname: 'SHARMA',
      givenNames: 'PRIYA',
      valid: true,
    })
  })

  it('fixes a look-alike in the document number when the check digits decide it', () => {
    // O read for 0 at the end of the ICAO ID-card specimen's number.
    const ocr = ['I<UTOD2314589O7<<<<<<<<<<<<<<<', '7408122F1204159UTO<<<<<<<<<<<6', 'ERIKSSON<<ANNA<MARIA<<<<<<<<<<'].join('\n')
    expect(parseMrz(ocr, NOW)).toMatchObject({ idNumber: 'D23145890', valid: true })
  })

  it('cannot tell L from 1 where both give the same check digit (the agent compares with the original)', () => {
    // What tesseract returned for the passport specimen: its L read as 1.
    const ocr = ['P<UTOERIKSSON<<ANNA<KMARIALLLLLLLLLLLLLLLLLLL', '1898902C36UTO7408122F1204159ZE184226B<<<<<10'].join('\n')
    expect(checkDigit('L898902C3')).toBe(checkDigit('1898902C3'))
    expect(parseMrz(ocr, NOW)).toMatchObject({ idNumber: '1898902C3', surname: 'ERIKSSON', expiry: '2012-04-15', valid: true })
  })

  it('keeps double letters in names', () => {
    const text = ['P<UTOKELLY<<WILLIAM<<<<<<<<<<<<<<<<<<<<<<<<<', 'L898902C36UTO7408122F1204159ZE184226B<<<<<10'].join('\n')
    expect(parseMrz(text, NOW)).toMatchObject({ surname: 'KELLY', givenNames: 'WILLIAM', valid: true })
  })

  it('returns null when there is no MRZ', () => {
    expect(parseMrz('UNITED ARAB EMIRATES\nResident Identity Card\nName: Priya', NOW)).toBeNull()
  })

  it('formats Emirates ID numbers and counts days to expiry', () => {
    expect(formatEmiratesId('784199012345671')).toBe('784-1990-1234567-1')
    expect(formatEmiratesId('12345')).toBe('12345')
    expect(daysToExpiry('2026-12-20', NOW)).toBe(10)
    expect(daysToExpiry('2026-12-01', NOW)).toBe(-9)
    expect(daysToExpiry('', NOW)).toBeNull()
  })
})
