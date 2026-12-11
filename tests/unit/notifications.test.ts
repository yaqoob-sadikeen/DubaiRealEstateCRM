// Push notifications: timing, wording, preferences, devices and safety checks.

import { describe, expect, it } from 'vitest'
import {
  deviceLabel,
  isPushServiceUrl,
  messages,
  parseOpenTarget,
  reminderDue,
  reminderKey,
  resolvePrefs,
  summaryKey,
  summaryMessage,
  summaryWindowOpen,
  whenLabel,
} from '@/lib/notifications'

const at = (iso: string) => new Date(iso)
const NOW = at('2026-12-14T06:00:00Z') // 10:00 Dubai
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000)

describe('preferences', () => {
  it('turns everything on unless the person turned it off', () => {
    expect(resolvePrefs(null)).toEqual({ assignments: true, reminders: true, summary: true })
    expect(resolvePrefs({ summary: false })).toEqual({ assignments: true, reminders: true, summary: false })
    expect(resolvePrefs({ reminders: 'no' as unknown as boolean }).reminders).toBe(true)
  })
})

describe('reminder timing', () => {
  it('reminds 15 minutes ahead and still sends recently missed ones', () => {
    expect(reminderDue(minutes(15), 15, NOW)).toBe(true)
    expect(reminderDue(minutes(1), 15, NOW)).toBe(true)
    expect(reminderDue(minutes(16), 15, NOW)).toBe(false)
    expect(reminderDue(minutes(-9), 15, NOW)).toBe(true)
    expect(reminderDue(minutes(-11), 15, NOW)).toBe(false)
    expect(reminderDue(minutes(60), 60, NOW)).toBe(true)
  })

  it('uses a new key when the time changes, so a moved task is reminded again', () => {
    expect(reminderKey('task', 't1', minutes(10))).not.toBe(reminderKey('task', 't1', minutes(70)))
    expect(reminderKey('task', 't1', minutes(10))).toBe(reminderKey('task', 't1', minutes(10)))
  })

  it('sends the morning summary from 08:30 to 11:00 Dubai time, once per Dubai day', () => {
    expect(summaryWindowOpen(at('2026-12-14T04:29:00Z'))).toBe(false) // 08:29
    expect(summaryWindowOpen(at('2026-12-14T04:30:00Z'))).toBe(true) // 08:30
    expect(summaryWindowOpen(at('2026-12-14T06:59:00Z'))).toBe(true) // 10:59
    expect(summaryWindowOpen(at('2026-12-14T07:00:00Z'))).toBe(false) // 11:00
    expect(summaryKey(at('2026-12-13T21:00:00Z'))).toBe('summary:2026-12-14') // 01:00 Dubai next day
  })
})

describe('messages', () => {
  it('puts the Dubai time in the title and links to the lead', () => {
    const task = messages.taskReminder({ id: 't1', title: 'Send brochure', dueAt: minutes(15), leadId: 'l1', leadName: 'Priya Sharma' })
    expect(task).toMatchObject({ title: 'Task due at 10:15 AM', body: 'Send brochure · Priya Sharma', url: '/?lead=l1' })
    expect(messages.taskReminder({ id: 't2', title: 'Team meeting', dueAt: minutes(15) }).url).toBe('/?page=tasks')
    expect(messages.viewingReminder({ id: 'v1', leadId: 'l1', leadName: 'Priya', place: 'Marina Vista 1204', at: minutes(60) }).title).toBe(
      'Viewing at 11:00 AM',
    )
  })

  it('names who assigned the lead and how many were imported', () => {
    expect(messages.leadAssigned({ id: 'l1', name: 'Priya', source: 'Bayut' }, 'Sara').body).toBe('Priya · Bayut · from Sara')
    expect(messages.leadAssigned({ id: 'l1', name: 'Priya', source: 'Bayut' }).body).toBe('Priya · Bayut')
    expect(messages.leadsAssigned(1, 'Sara').title).toBe('New lead assigned to you')
    expect(messages.leadsAssigned(12, 'Sara').title).toBe('12 new leads assigned to you')
  })

  it('describes when a booked viewing is', () => {
    expect(whenLabel(minutes(60), NOW)).toBe('Today, 11:00 AM')
    expect(whenLabel(minutes(24 * 60), NOW)).toBe('Tomorrow, 10:00 AM')
    const booked = messages.viewingBooked({ leadId: 'l1', leadName: 'Priya', place: 'Marina Vista', at: minutes(60) }, 'Sara', false, NOW)
    expect(booked.body).toBe('Priya · Marina Vista · Today, 11:00 AM (by Sara)')
    expect(messages.viewingBooked({ leadId: 'l1', leadName: 'Priya', place: 'X', at: minutes(60) }, 'Sara', true, NOW).title).toBe('Viewing moved')
  })
})

describe('morning summary', () => {
  const none = { viewingsToday: 0, tasksToday: 0, followUpsToday: 0, tasksOverdue: 0, followUpsOverdue: 0, paymentsOverdue: 0, unassigned: 0 }

  it('says nothing when there is nothing to do', () => {
    expect(summaryMessage('Aisha Khan', none)).toBeNull()
  })

  it('lists today, overdue and waiting leads with correct plurals', () => {
    const message = summaryMessage('Aisha Khan', {
      ...none,
      viewingsToday: 2,
      tasksToday: 1,
      tasksOverdue: 3,
      paymentsOverdue: 1,
      unassigned: 4,
    })
    expect(message?.title).toBe('Good morning, Aisha')
    expect(message?.body).toBe('Today: 2 viewings, 1 task. Overdue: 3 tasks, 1 client payment. 4 leads waiting for an agent.')
  })
})

describe('devices', () => {
  it('names the browser and system', () => {
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe('Chrome on Android')
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1')).toBe(
      'Safari on iPhone',
    )
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Edge on Windows')
    expect(deviceLabel('')).toBe('Browser')
  })

  it('accepts only real push services as addresses', () => {
    expect(isPushServiceUrl('https://fcm.googleapis.com/fcm/send/abc:123')).toBe(true)
    expect(isPushServiceUrl('https://web.push.apple.com/QGx')).toBe(true)
    expect(isPushServiceUrl('https://updates.push.services.mozilla.com/wpush/v2/gAAA')).toBe(true)
    expect(isPushServiceUrl('https://wns2-par02p.notify.windows.com/w/?token=x')).toBe(true)
    expect(isPushServiceUrl('http://fcm.googleapis.com/fcm/send/abc')).toBe(false)
    expect(isPushServiceUrl('https://fcm.googleapis.com.evil.example/x')).toBe(false)
    expect(isPushServiceUrl('https://evilfcm.googleapis.com.example/x')).toBe(false)
    expect(isPushServiceUrl('https://localhost/x')).toBe(false)
    expect(isPushServiceUrl('https://fcm.googleapis.com:8443/x')).toBe(false)
    expect(isPushServiceUrl('https://user@fcm.googleapis.com/x')).toBe(false)
    expect(isPushServiceUrl(42)).toBe(false)
  })
})

describe('opening a notification', () => {
  it('reads the lead or screen and ignores anything else', () => {
    expect(parseOpenTarget('https://crm.example/?lead=3f2c9a1e-0000-4000-8000-000000000001')).toEqual({
      leadId: '3f2c9a1e-0000-4000-8000-000000000001',
    })
    expect(parseOpenTarget('/?page=tasks')).toEqual({ page: 'tasks' })
    expect(parseOpenTarget('/?page=settings')).toBeNull()
    expect(parseOpenTarget('/?lead=<script>')).toBeNull()
    expect(parseOpenTarget('/')).toBeNull()
  })
})
