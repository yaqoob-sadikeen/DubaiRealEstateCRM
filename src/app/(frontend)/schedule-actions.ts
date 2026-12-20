'use server'

// "Move all overdue to tomorrow": after a busy day, a person's own overdue tasks
// and follow-ups move to the same time tomorrow in one go. Only their own items
// (a manager's team keeps its own plans).

import { and, eq, inArray, isNull, lt, notInArray } from 'drizzle-orm'
import { db } from '@/db'
import { crmTasks, leads } from '@/db/schema'
import { leadScope, taskScope } from '@/lib/access'
import { fail, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { scopedLeads } from '@/lib/crm-data'
import { isUuid } from '@/lib/lead-validation'
import { logError } from '@/lib/log'
import { movedMessage, tomorrowSameTime } from '@/lib/reschedule'
import type { Lead } from '@/data/mockData'

const MAX_ITEMS = 500

const ids = (value: unknown) =>
  Array.isArray(value) ? [...new Set(value.filter((id): id is string => isUuid(id)))].slice(0, MAX_ITEMS) : []

export async function moveOverdueToTomorrowAction(input: {
  taskIds: string[]
  leadIds: string[]
}): Promise<ActionResult<{ tasks: Array<{ id: string; dueAt: string }>; leads: Lead[]; message: string }>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const taskIds = ids(input?.taskIds)
  const leadIds = ids(input?.leadIds)
  if (!taskIds.length && !leadIds.length) return fail('Nothing overdue to move.')
  const now = new Date()
  try {
    const tasks = taskIds.length
      ? await db
          .select({ id: crmTasks.id, dueAt: crmTasks.dueAt })
          .from(crmTasks)
          .where(
            and(
              inArray(crmTasks.id, taskIds),
              eq(crmTasks.assigneeId, user.id),
              eq(crmTasks.status, 'open'),
              lt(crmTasks.dueAt, now),
              taskScope(user),
            ),
          )
      : []
    const followUps = leadIds.length
      ? await db
          .select({ id: leads.id, name: leads.name, teamId: leads.teamId, at: leads.nextFollowUp })
          .from(leads)
          .where(
            and(
              inArray(leads.id, leadIds),
              eq(leads.assignedAgentId, user.id),
              isNull(leads.archivedAt),
              notInArray(leads.stage, ['won', 'lost']),
              lt(leads.nextFollowUp, now),
              leadScope(user),
            ),
          )
      : []
    const movedTasks = tasks.map((task) => ({ id: task.id, dueAt: tomorrowSameTime(task.dueAt.toISOString(), now) }))
    await db.transaction(async (tx) => {
      for (const task of movedTasks) {
        await tx.update(crmTasks).set({ dueAt: new Date(task.dueAt) }).where(eq(crmTasks.id, task.id))
      }
      for (const lead of followUps) {
        await tx
          .update(leads)
          .set({ nextFollowUp: new Date(tomorrowSameTime(lead.at!.toISOString(), now)) })
          .where(eq(leads.id, lead.id))
      }
    })
    for (const lead of followUps) {
      await audit({
        actor: user,
        action: 'lead.update',
        entityType: 'lead',
        entityId: lead.id,
        teamId: lead.teamId,
        summary: `Moved the overdue follow-up with ${lead.name} to tomorrow`,
        changes: { nextFollowUp: [lead.at?.toISOString() ?? null, tomorrowSameTime(lead.at!.toISOString(), now)] },
      })
    }
    const message = movedMessage(movedTasks.length, followUps.length)
    if (movedTasks.length) {
      await audit({
        actor: user,
        action: 'task.reschedule',
        entityType: 'task',
        teamId: user.teamId,
        summary: `${user.name} moved ${movedTasks.length} overdue task${movedTasks.length === 1 ? '' : 's'} to tomorrow`,
      })
    }
    const updatedLeads = followUps.length
      ? await scopedLeads(
          user,
          inArray(
            leads.id,
            followUps.map((lead) => lead.id),
          ),
        )
      : []
    return { ok: true, data: { tasks: movedTasks, leads: updatedLeads, message } }
  } catch (error) {
    logError('moveOverdueToTomorrowAction', error, { userId: user.id })
    return fail('The overdue items could not be moved. Please try again.')
  }
}
