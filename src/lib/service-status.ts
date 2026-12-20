import 'server-only'

// When each outside service last worked or failed, for the admin's System health
// page (src/lib/system-health.ts). Recording never throws and never stores client
// details: only plain problem descriptions such as "Sign-in to the mail server
// was refused".

import { db } from '@/db'
import { serviceStatus } from '@/db/schema'

export const SERVICES = ['email', 'whatsapp-send', 'whatsapp-webhook', 'push', 'scheduler', 'follow-ups', 'backup'] as const
export type ServiceName = (typeof SERVICES)[number]

/** Successes are written at most this often per service (failures always). */
const OK_EVERY_MS = 60_000
const lastOkWrite = new Map<ServiceName, number>()

let disabled = false
/** Unit tests without a database switch recording off. */
export const setServiceStatusForTests = (off: boolean) => {
  disabled = off
}

export async function recordServiceOk(service: ServiceName, at: Date = new Date()) {
  if (disabled) return
  const last = lastOkWrite.get(service) ?? 0
  if (at.getTime() - last < OK_EVERY_MS) return
  lastOkWrite.set(service, at.getTime())
  try {
    await db
      .insert(serviceStatus)
      .values({ service, lastOkAt: at })
      .onDuplicateKeyUpdate({ set: { lastOkAt: at } })
  } catch {
    // Health records must never break the work they describe.
  }
}

export async function recordServiceError(service: ServiceName, problem: string, at: Date = new Date()) {
  if (disabled) return
  const lastError = problem.replace(/\s+/g, ' ').trim().slice(0, 200) || 'Unknown problem'
  try {
    await db
      .insert(serviceStatus)
      .values({ service, lastErrorAt: at, lastError })
      .onDuplicateKeyUpdate({ set: { lastErrorAt: at, lastError } })
  } catch {
    // As above.
  }
}

export type ServiceRecord = { lastOkAt: Date | null; lastErrorAt: Date | null; lastError: string | null }

export async function readServiceStatus(): Promise<Map<string, ServiceRecord>> {
  const rows = await db.select().from(serviceStatus)
  return new Map(rows.map((row) => [row.service, { lastOkAt: row.lastOkAt, lastErrorAt: row.lastErrorAt, lastError: row.lastError }]))
}
