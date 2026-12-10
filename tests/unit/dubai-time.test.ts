import { describe, expect, it } from 'vitest'
import {
  addDaysToKey,
  dayLabel,
  defaultTaskDue,
  dubaiDayKey,
  dubaiParts,
  formatDateTime,
  formatRelative,
  isoFromDubai,
  isPast,
  isToday,
  weekRangeLabel,
  weekStartKey,
} from '@/lib/dubai-time'

// 2026-12-10 is a Thursday.
const at = (iso: string) => new Date(iso)

describe('Dubai time (UTC+4, no daylight saving)', () => {
  it('converts a moment to the Dubai day and clock', () => {
    // 21:30 UTC is already 01:30 the next day in Dubai.
    expect(dubaiParts(at('2026-12-10T21:30:00Z'))).toEqual({ date: '2026-12-11', time: '01:30' })
    expect(dubaiParts(at('2026-06-15T08:00:00Z'))).toEqual({ date: '2026-06-15', time: '12:00' })
  })

  it('turns a Dubai day and time back into the right moment', () => {
    expect(isoFromDubai('2026-12-10', '15:30')).toBe('2026-12-10T11:30:00.000Z')
    expect(isoFromDubai('2026-12-11', '01:00')).toBe('2026-12-10T21:00:00.000Z')
    expect(isoFromDubai('2026-12-10')).toBe('2026-12-10T08:00:00.000Z') // default midday
  })

  it('shifts day keys across month and year boundaries', () => {
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDaysToKey('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDaysToKey('2028-03-01', -1)).toBe('2028-02-29') // leap year
  })

  it('finds the Monday of the week', () => {
    expect(weekStartKey('2026-12-10')).toBe('2026-12-07') // Thursday → Monday
    expect(weekStartKey('2026-12-07')).toBe('2026-12-07') // Monday stays
    expect(weekStartKey('2026-12-13')).toBe('2026-12-07') // Sunday belongs to that week
  })

  it('labels days relative to today', () => {
    const now = at('2026-12-10T10:00:00Z')
    expect(dayLabel('2026-12-10', now)).toBe('Today')
    expect(dayLabel('2026-12-11', now)).toBe('Tomorrow')
    expect(dayLabel('2026-12-09', now)).toBe('Yesterday')
    expect(dayLabel('2026-12-15', now)).toBe('Tue 15 Dec')
    expect(dayLabel('2027-01-05', now)).toBe('5 Jan 2027')
  })

  it('knows "today" by the Dubai date, not the UTC date', () => {
    const lateEvening = at('2026-12-10T21:00:00Z') // 01:00 on 11 Dec in Dubai
    expect(dubaiDayKey(lateEvening)).toBe('2026-12-11')
    expect(isToday('2026-12-11T05:00:00Z', lateEvening)).toBe(true)
    expect(isToday('2026-12-10T15:00:00Z', lateEvening)).toBe(false)
  })

  it('formats empty and invalid dates safely', () => {
    expect(formatDateTime(null)).toBe('Not scheduled')
    expect(formatDateTime('not a date', 'Nope')).toBe('Nope')
    expect(formatRelative(undefined)).toBe('No activity yet')
    expect(isPast(null)).toBe(false)
  })

  it('describes how long ago something happened', () => {
    expect(formatRelative(new Date(Date.now() - 30_000))).toBe('Just now')
    expect(formatRelative(new Date(Date.now() - 5 * 60_000))).toBe('5 min ago')
  })

  it('prints the Monday–Sunday range', () => {
    expect(weekRangeLabel(at('2026-12-10T10:00:00Z'))).toBe('7 – 13 Dec')
    expect(weekRangeLabel(at('2026-12-30T10:00:00Z'))).toBe('28 Dec – 3 Jan')
  })

  it('defaults a new task to a due time that is not already past', () => {
    // 09:00, 16:30 and 23:15 in Dubai.
    expect(defaultTaskDue(at('2026-12-10T05:00:00Z'))).toEqual({ date: '2026-12-10', time: '17:00' })
    expect(defaultTaskDue(at('2026-12-10T12:30:00Z'))).toEqual({ date: '2026-12-10', time: '18:00' })
    expect(defaultTaskDue(at('2026-12-10T19:15:00Z'))).toEqual({ date: '2026-12-11', time: '09:00' })
  })
})
