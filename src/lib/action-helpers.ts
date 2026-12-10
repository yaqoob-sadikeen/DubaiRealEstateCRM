import 'server-only'

// Shared pieces for every Server Action file ('use server' files may only
// export async functions, so these live here).

import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { leads, type DbUser } from '@/db/schema'
import { leadScope } from '@/lib/access'
import { isUuid } from '@/lib/lead-validation'
import { logWarn } from '@/lib/log'
import { LIMITS, rateLimit } from '@/lib/rate-limit'

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; fields?: Record<string, string> }

export const fail = (error: string, fields?: Record<string, string>): ActionResult<never> => ({
  ok: false,
  error,
  fields,
})

export const SESSION_EXPIRED = 'Your session has expired. Please sign in again.'
export const NOT_AVAILABLE = 'This lead is not available to you.'

/** Refuses the request when this person is sending far too many (stops runaway scripts). */
export function throttle(user: DbUser) {
  const { max, windowMs } = LIMITS.actionsPerUser
  const { ok, retryAfterSec } = rateLimit(`actions:${user.id}`, max, windowMs)
  if (ok) return null
  logWarn('rateLimit', 'Too many actions', { userId: user.id })
  return fail(`Too many requests. Please wait ${retryAfterSec} seconds and try again.`)
}

/** A (non-archived) lead the current user may see, or undefined. */
export async function findLeadInScope(user: DbUser, leadId: unknown) {
  if (!isUuid(leadId)) return undefined
  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, leadId), isNull(leads.archivedAt), leadScope(user)))
    .limit(1)
  return lead
}
