import 'server-only'

import { headers } from 'next/headers'
import { db } from '@/db'
import { auditLog, type DbUser } from '@/db/schema'
import { logError } from '@/lib/log'

export type AuditEntry = {
  /** The signed-in person, or a name for events without an account (e.g. a denied sign-in). */
  actor: DbUser | { name: string; id?: null }
  action: string
  entityType: string
  entityId?: string | null
  summary: string
  teamId?: string | null
  changes?: Record<string, [unknown, unknown]> | null
}

/**
 * The caller's IP address as seen by the hosting proxy (best effort).
 * Uses the proxy-set x-real-ip, else the LAST x-forwarded-for entry: that one is
 * added by the proxy itself, while earlier entries can be faked by the browser.
 */
export async function requestIp() {
  try {
    const list = await headers()
    const forwarded = list.get('x-forwarded-for')?.split(',').map((part) => part.trim()).filter(Boolean)
    return (list.get('x-real-ip') || forwarded?.[forwarded.length - 1] || '').slice(0, 45) || null
  } catch {
    return null
  }
}

/**
 * Appends an audit entry. Never throws: a failure to record is logged, and the
 * person's action still succeeds.
 */
export async function audit(entry: AuditEntry) {
  try {
    await db.insert(auditLog).values({
      actorId: entry.actor.id ?? null,
      actorName: entry.actor.name.slice(0, 120),
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      summary: entry.summary.slice(0, 300),
      changes: entry.changes && Object.keys(entry.changes).length ? entry.changes : null,
      teamId: entry.teamId ?? ('teamId' in entry.actor ? entry.actor.teamId : null) ?? null,
      ip: await requestIp(),
    })
  } catch (error) {
    logError('audit', error, { action: entry.action, entityId: entry.entityId ?? null })
  }
}

export { diff } from './record-diff'
