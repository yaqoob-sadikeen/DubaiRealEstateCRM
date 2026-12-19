'use server'

// Leads the screens don't keep in the browser: won or lost leads last changed
// before the window in src/lib/lead-window.ts. The Leads page fetches them a
// page at a time; reports that reach further back fetch the ones they need.

import { and, eq, gte, like, or, sql, type SQL } from 'drizzle-orm'
import { LEAD_SOURCES, leads } from '@/db/schema'
import type { Lead } from '@/data/mockData'
import { fail, NOT_AVAILABLE, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { countScopedLeads, olderClosedLeads, scopedLeads } from '@/lib/crm-data'
import { isUuid } from '@/lib/lead-validation'
import { logError } from '@/lib/log'

export type OlderLeadsQuery = { query?: string; stage?: string; source?: string; page?: number; pageSize?: number }

const MAX_PAGE_SIZE = 100
const likeText = (value: string) => `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`

/** One page of older closed leads, most recently closed first, with the total. */
export async function olderLeadsAction(input: OlderLeadsQuery): Promise<ActionResult<{ leads: Lead[]; total: number }>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(Number(input?.pageSize) || 25)))
  const page = Math.max(1, Math.floor(Number(input?.page) || 1))
  const text = typeof input?.query === 'string' ? input.query.trim().slice(0, 100) : ''
  const digits = text.replace(/\D/g, '')
  const stage = input?.stage === 'Won' ? 'won' : input?.stage === 'Lost' ? 'lost' : null
  const source = (LEAD_SOURCES as readonly string[]).includes(String(input?.source)) ? (input.source as (typeof LEAD_SOURCES)[number]) : null
  // Older leads are all won or lost: any other stage filter matches none.
  if (input?.stage && input.stage !== 'All stages' && !stage) return { ok: true, data: { leads: [], total: 0 } }
  const filters: Array<SQL | undefined> = [olderClosedLeads()]
  if (text) {
    filters.push(
      or(
        like(leads.name, likeText(text)),
        like(leads.email, likeText(text)),
        digits.length >= 3 ? sql`regexp_replace(${leads.phone}, '[^0-9]', '') like ${likeText(digits)}` : undefined,
      ),
    )
  }
  if (stage) filters.push(eq(leads.stage, stage))
  if (source) filters.push(eq(leads.source, source))
  else if (input?.source && input.source !== 'All sources') return { ok: true, data: { leads: [], total: 0 } }
  const where = and(...filters)
  try {
    const [rows, total] = await Promise.all([
      scopedLeads(user, where, { limit: pageSize, offset: (page - 1) * pageSize, recentlyChangedFirst: true }),
      countScopedLeads(user, where),
    ])
    return { ok: true, data: { leads: rows, total } }
  } catch (error) {
    logError('olderLeadsAction', error, { userId: user.id })
    return fail('Older leads could not be loaded.')
  }
}

/** Older closed leads created since `fromISO` (all of them when null), for reports. */
export async function reportLeadsAction(fromISO: string | null): Promise<ActionResult<Lead[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const from = fromISO ? new Date(fromISO) : null
  if (from && Number.isNaN(from.getTime())) return fail('Choose a valid period.')
  try {
    const rows = await scopedLeads(user, and(olderClosedLeads(), from ? gte(leads.createdAt, from) : undefined), { limit: 20000 })
    return { ok: true, data: rows }
  } catch (error) {
    logError('reportLeadsAction', error, { userId: user.id })
    return fail('Older leads for this report could not be loaded.')
  }
}

/** One lead by id (e.g. an older closed lead opened from a deal or task). */
export async function loadLeadAction(leadId: string): Promise<ActionResult<Lead>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isUuid(leadId)) return fail(NOT_AVAILABLE)
  try {
    const [lead] = await scopedLeads(user, eq(leads.id, leadId), { limit: 1 })
    return lead ? { ok: true, data: lead } : fail(NOT_AVAILABLE)
  } catch (error) {
    logError('loadLeadAction', error, { userId: user.id })
    return fail(NOT_AVAILABLE)
  }
}
