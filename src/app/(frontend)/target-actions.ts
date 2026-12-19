'use server'

// Monthly targets (Dashboard → Targets). Managers set them for the agents in
// their team; the admin for managers and agents. Nobody sets their own.

import { and, eq, inArray, ne } from 'drizzle-orm'
import { db } from '@/db'
import { salesTargets, users } from '@/db/schema'
import { fail, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { logError } from '@/lib/log'
import { cleanTarget, monthKey, type TargetItem } from '@/lib/targets'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

export async function saveTargetsAction(
  month: string,
  rows: Array<{ userId: string; deals: unknown; viewings: unknown; commission: unknown }>,
): Promise<ActionResult<TargetItem[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (user.role === 'agent') return fail('Only managers and the admin can set targets.')
  // This month or the next one (to plan ahead).
  const now = new Date()
  const allowed = [monthKey(now), monthKey(new Date(now.getTime() + 32 * 24 * 60 * 60 * 1000))]
  if (typeof month !== 'string' || !MONTH.test(month) || !allowed.includes(month)) {
    return fail('Targets can be set for this month or next month.')
  }
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 200) return fail('Nothing to save.')

  const cleaned: Array<{ userId: string; deals: number; viewings: number; commission: number }> = []
  for (const row of rows) {
    const values = cleanTarget(row)
    if (typeof values === 'string') return fail(values)
    if (typeof row.userId !== 'string') return fail('Choose a person.')
    cleaned.push({ userId: row.userId, ...values })
  }
  const ids = [...new Set(cleaned.map((row) => row.userId))]
  if (ids.includes(user.id)) return fail('Your own targets are set by the admin.')

  try {
    // Who this person may set targets for.
    const people = await db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(
        and(
          inArray(users.id, ids),
          eq(users.active, true),
          ne(users.role, 'admin'),
          user.role === 'manager' ? and(eq(users.role, 'agent'), eq(users.teamId, user.teamId ?? '')) : undefined,
        ),
      )
    if (people.length !== ids.length) {
      return fail(user.role === 'manager' ? 'You can set targets for the agents in your team only.' : 'Choose active managers or agents.')
    }
    await db.transaction(async (tx) => {
      for (const row of cleaned) {
        await tx
          .insert(salesTargets)
          .values({ id: crypto.randomUUID(), userId: row.userId, month, deals: row.deals, viewings: row.viewings, commission: row.commission, setById: user.id })
          .onDuplicateKeyUpdate({ set: { deals: row.deals, viewings: row.viewings, commission: row.commission, setById: user.id, updatedAt: new Date() } })
      }
    })
    const names = people.map((person) => person.name).join(', ')
    await audit({
      actor: user,
      action: 'targets.save',
      entityType: 'targets',
      summary: `Set ${month} targets for ${names}`.slice(0, 300),
    })
    return { ok: true, data: cleaned.map((row) => ({ ...row, month })) }
  } catch (error) {
    logError('saveTargetsAction', error, { userId: user.id })
    return fail('The targets could not be saved.')
  }
}
