import 'server-only'

// Reminders and the morning summary. A timer in the server (started from
// src/instrumentation.ts) runs `runReminderPass` every minute. Each reminder is
// recorded in push_deliveries, so it goes out once even if two servers run, or
// the pass runs twice.

import { and, count, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, notInArray } from 'drizzle-orm'
import { db } from '@/db'
import {
  bookingPayments,
  crmTasks,
  deals,
  leads,
  properties,
  pushDeliveries,
  pushSubscriptions,
  users,
  viewings,
  type DbUser,
} from '@/db/schema'
import { dealScope } from '@/lib/access'
import { addDaysToKey, dubaiDayKey, dubaiDayStart } from '@/lib/dubai-time'
import { logError, logWarn } from '@/lib/log'
import {
  messages,
  REMINDER_MINUTES,
  reminderKey,
  reminderWindow,
  resolvePrefs,
  summaryKey,
  summaryMessage,
  summaryWindowOpen,
  type SummaryCounts,
} from '@/lib/notifications'
import { pushConfigured, sendPush } from '@/lib/push'
import { runFollowUps } from '@/lib/follow-up-runner'
import { recordServiceOk } from '@/lib/service-status'

const CLOSED_STAGES = ['won', 'lost'] as const
const KEEP_DELIVERIES_DAYS = 30

/** People with at least one device that accepts notifications. */
async function subscribers(): Promise<DbUser[]> {
  const ids = db.selectDistinct({ userId: pushSubscriptions.userId }).from(pushSubscriptions)
  return db
    .select()
    .from(users)
    .where(and(eq(users.active, true), inArray(users.id, ids)))
}

async function sendReminders(people: DbUser[], now: Date) {
  const ids = people.filter((person) => resolvePrefs(person.notificationPrefs).reminders).map((person) => person.id)
  if (!ids.length) return 0
  let sent = 0

  const taskWindow = reminderWindow(REMINDER_MINUTES.task, now)
  const tasks = await db
    .select({
      id: crmTasks.id,
      title: crmTasks.title,
      dueAt: crmTasks.dueAt,
      assigneeId: crmTasks.assigneeId,
      leadId: crmTasks.leadId,
      leadName: leads.name,
    })
    .from(crmTasks)
    .leftJoin(leads, eq(leads.id, crmTasks.leadId))
    .where(
      and(
        eq(crmTasks.status, 'open'),
        inArray(crmTasks.assigneeId, ids),
        gt(crmTasks.dueAt, taskWindow.from),
        lte(crmTasks.dueAt, taskWindow.to),
      ),
    )
  for (const task of tasks) {
    sent += await sendPush([task.assigneeId], messages.taskReminder(task), {
      kind: 'reminders',
      key: reminderKey('task', task.id, task.dueAt),
    })
  }

  const followWindow = reminderWindow(REMINDER_MINUTES.followUp, now)
  const followUps = await db
    .select({ id: leads.id, name: leads.name, at: leads.nextFollowUp, agentId: leads.assignedAgentId })
    .from(leads)
    .where(
      and(
        isNull(leads.archivedAt),
        notInArray(leads.stage, [...CLOSED_STAGES]),
        inArray(leads.assignedAgentId, ids),
        // A brand-new lead has just been announced (or entered by the agent): no reminder on top.
        lt(leads.createdAt, new Date(now.getTime() - REMINDER_MINUTES.followUp * 60_000)),
        gt(leads.nextFollowUp, followWindow.from),
        lte(leads.nextFollowUp, followWindow.to),
      ),
    )
  for (const lead of followUps) {
    if (!lead.at) continue
    sent += await sendPush([lead.agentId], messages.followUpReminder({ id: lead.id, name: lead.name, at: lead.at }), {
      kind: 'reminders',
      key: reminderKey('followup', lead.id, lead.at),
    })
  }

  const viewingWindow = reminderWindow(REMINDER_MINUTES.viewing, now)
  const upcoming = await db
    .select({
      id: viewings.id,
      at: viewings.scheduledAt,
      agentId: viewings.agentId,
      leadId: viewings.leadId,
      leadName: leads.name,
      location: viewings.location,
      propertyTitle: properties.title,
    })
    .from(viewings)
    .innerJoin(leads, eq(leads.id, viewings.leadId))
    .leftJoin(properties, eq(properties.id, viewings.propertyId))
    .where(
      and(
        eq(viewings.status, 'scheduled'),
        inArray(viewings.agentId, ids),
        gt(viewings.scheduledAt, viewingWindow.from),
        lte(viewings.scheduledAt, viewingWindow.to),
      ),
    )
  for (const viewing of upcoming) {
    sent += await sendPush(
      [viewing.agentId],
      messages.viewingReminder({
        id: viewing.id,
        leadId: viewing.leadId,
        leadName: viewing.leadName,
        place: viewing.propertyTitle || viewing.location || 'Viewing',
        at: viewing.at,
      }),
      { kind: 'reminders', key: reminderKey('viewing', viewing.id, viewing.at) },
    )
  }
  return sent
}

/** Today's work and anything overdue for one person (their own items; managers also their team's). */
export async function summaryCounts(user: DbUser, now: Date = new Date()): Promise<SummaryCounts> {
  const tomorrow = dubaiDayStart(addDaysToKey(dubaiDayKey(now), 1))
  const number = async (query: Promise<Array<{ value: number }>>) => (await query)[0]?.value ?? 0
  const myOpenTasks = and(eq(crmTasks.assigneeId, user.id), eq(crmTasks.status, 'open'))
  const myOpenLeads = and(
    eq(leads.assignedAgentId, user.id),
    isNull(leads.archivedAt),
    notInArray(leads.stage, [...CLOSED_STAGES]),
  )
  return {
    viewingsToday: await number(
      db
        .select({ value: count() })
        .from(viewings)
        .where(
          and(
            eq(viewings.agentId, user.id),
            eq(viewings.status, 'scheduled'),
            gte(viewings.scheduledAt, now),
            lt(viewings.scheduledAt, tomorrow),
          ),
        ),
    ),
    tasksToday: await number(
      db
        .select({ value: count() })
        .from(crmTasks)
        .where(and(myOpenTasks, gte(crmTasks.dueAt, now), lt(crmTasks.dueAt, tomorrow))),
    ),
    tasksOverdue: await number(
      db.select({ value: count() }).from(crmTasks).where(and(myOpenTasks, lt(crmTasks.dueAt, now))),
    ),
    followUpsToday: await number(
      db
        .select({ value: count() })
        .from(leads)
        .where(and(myOpenLeads, gte(leads.nextFollowUp, now), lt(leads.nextFollowUp, tomorrow))),
    ),
    followUpsOverdue: await number(
      db.select({ value: count() }).from(leads).where(and(myOpenLeads, lt(leads.nextFollowUp, now))),
    ),
    paymentsOverdue: await number(
      db
        .select({ value: count() })
        .from(bookingPayments)
        .innerJoin(deals, eq(deals.id, bookingPayments.dealId))
        .where(
          and(
            dealScope(user),
            notInArray(deals.stage, ['cancelled']),
            eq(bookingPayments.status, 'pending'),
            isNotNull(bookingPayments.dueAt),
            lt(bookingPayments.dueAt, now),
          ),
        ),
    ),
  }
}

async function sendSummaries(people: DbUser[], now: Date) {
  if (!summaryWindowOpen(now)) return 0
  const key = summaryKey(now)
  const wanted = people.filter((person) => resolvePrefs(person.notificationPrefs).summary)
  if (!wanted.length) return 0
  const done = new Set(
    (
      await db
        .select({ userId: pushDeliveries.userId })
        .from(pushDeliveries)
        .where(
          and(
            eq(pushDeliveries.key, key),
            inArray(
              pushDeliveries.userId,
              wanted.map((person) => person.id),
            ),
          ),
        )
    ).map((row) => row.userId),
  )
  let sent = 0
  for (const person of wanted.filter((item) => !done.has(item.id))) {
    const message = summaryMessage(person.name, await summaryCounts(person, now))
    if (message) sent += await sendPush([person.id], message, { kind: 'summary', key })
    // Nothing to report: remember that, so we don't count again every minute.
    else await db.insert(pushDeliveries).values({ userId: person.id, key }).catch(() => undefined)
  }
  return sent
}

let lastPrune = 0
// Kept on globalThis: the timer and the System health action may load separate copies of this module.
const LAST_PASS = Symbol.for('svish.schedulerLastPass')
const passes = globalThis as typeof globalThis & { [LAST_PASS]?: Date }

/** When this server's timer last finished a pass (for System health). */
export const lastSchedulerPass = () => passes[LAST_PASS] ?? null

/** One pass: due reminders, the morning summary, and tidying old delivery records. */
export async function runReminderPass(now: Date = new Date()) {
  let sent = 0
  if (pushConfigured()) {
    const people = await subscribers()
    if (people.length) {
      sent += await sendReminders(people, now)
      sent += await sendSummaries(people, now)
    }
  }
  if (now.getTime() - lastPrune > 60 * 60 * 1000) {
    lastPrune = now.getTime()
    const cutoff = new Date(now.getTime() - KEEP_DELIVERIES_DAYS * 24 * 60 * 60 * 1000)
    await db.delete(pushDeliveries).where(lt(pushDeliveries.createdAt, cutoff))
  }
  return sent
}

const STATE = Symbol.for('svish.pushScheduler')
type SchedulerState = { timer?: ReturnType<typeof setInterval> }

/**
 * Starts the every-minute pass once per server process: push reminders (when
 * push is set up) and the automatic follow-ups.
 */
export function startPushScheduler() {
  const global = globalThis as typeof globalThis & { [STATE]?: SchedulerState }
  if (global[STATE]) return
  global[STATE] = {}
  if (process.env.PUSH_REMINDERS === 'off') return
  if (!pushConfigured()) {
    logWarn('pushScheduler', 'Push notifications are off: VAPID keys are not set (run npm run push:keys).')
  }
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      const now = new Date()
      await runReminderPass(now)
      await runFollowUps(now)
      passes[LAST_PASS] = new Date()
      void recordServiceOk('scheduler', passes[LAST_PASS])
    } catch (error) {
      logError('pushScheduler', error)
    } finally {
      running = false
    }
  }
  setTimeout(() => void tick(), 15_000).unref?.()
  const timer = setInterval(() => void tick(), 60_000)
  timer.unref?.()
  global[STATE] = { timer }
}
