'use server'

// System health (Settings → System health, the admin only): checks each part of
// the CRM that depends on something outside it. Shows setting names, never their
// values, and no client data.

import { existsSync } from 'fs'
import { mkdir, readdir, readFile, rm, statfs, writeFile } from 'fs/promises'
import path from 'path'
import { count, eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { portalFeeds, pushSubscriptions, PORTALS } from '@/db/schema'
import { fail, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { emailConfigured, missingEmailSettings } from '@/lib/email'
import { isFirebaseServerConfigured } from '@/lib/firebase-admin'
import { loadSequence } from '@/lib/follow-up-runner'
import { logError } from '@/lib/log'
import { mfaConfigured } from '@/lib/mfa'
import { pushConfigured } from '@/lib/push'
import { lastSchedulerPass } from '@/lib/push-scheduler'
import { readServiceStatus } from '@/lib/service-status'
import {
  ago,
  backupCheck,
  portalCheck,
  schedulerCheck,
  serviceCheck,
  sortChecks,
  storageCheck,
  type HealthCheck,
  type HealthReport,
} from '@/lib/system-health'
import { whatsappConfigured } from '@/lib/whatsapp'

const PORTAL_NAMES: Record<(typeof PORTALS)[number], string> = { 'property-finder': 'Property Finder', bayut: 'Bayut' }

async function databaseCheck(): Promise<HealthCheck> {
  const base = { id: 'database', name: 'Database' }
  try {
    const [rows] = (await db.execute(sql`select count(*) as n from __drizzle_migrations`)) as unknown as [Array<{ n: number }>]
    const applied = Number(rows?.[0]?.n ?? 0)
    let expected: number | null = null
    try {
      const journal = JSON.parse(
        await readFile(path.join(/*turbopackIgnore: true*/ process.cwd(), 'drizzle', 'meta', '_journal.json'), 'utf8'),
      ) as { entries?: unknown[] }
      expected = journal.entries?.length ?? null
    } catch {
      // The standalone server may not ship the migration files.
    }
    if (expected != null && applied < expected) {
      return {
        ...base,
        state: 'problem',
        summary: `Connected, but ${expected - applied} database update${expected - applied === 1 ? ' is' : 's are'} not applied`,
        fix: 'Run npm run db:migrate on the server, then restart the app.',
      }
    }
    return { ...base, state: 'ok', summary: `Connected · ${applied} updates applied` }
  } catch (error) {
    logError('health.database', error)
    return { ...base, state: 'problem', summary: 'The database didn’t answer', fix: 'Check MySQL is running and DATABASE_URL.' }
  }
}

async function latestBackup(folder: string): Promise<Date | null> {
  if (!existsSync(folder)) return null
  let latest: Date | null = null
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    try {
      const manifest = JSON.parse(await readFile(path.join(folder, entry.name, 'manifest.json'), 'utf8')) as { createdAt?: string }
      const at = manifest.createdAt ? new Date(manifest.createdAt) : null
      if (at && !Number.isNaN(at.getTime()) && (!latest || at > latest)) latest = at
    } catch {
      // An unfinished or foreign folder.
    }
  }
  return latest
}

async function storageState() {
  const root = path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR || path.join(process.cwd(), 'storage'))
  let writable = false
  try {
    await mkdir(root, { recursive: true })
    const probe = path.join(root, `.health-${process.pid}`)
    await writeFile(probe, 'ok')
    await rm(probe, { force: true })
    writable = true
  } catch {
    writable = false
  }
  try {
    const disk = await statfs(root)
    return { writable, freeBytes: disk.bavail * disk.bsize, totalBytes: disk.blocks * disk.bsize }
  } catch {
    return { writable, freeBytes: null, totalBytes: null }
  }
}

export async function systemHealthAction(): Promise<ActionResult<HealthReport>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (user.role !== 'admin') return fail('Only administrators can see system health.')
  const now = new Date()
  try {
    const [records, database, sequence, devices, feeds, storage] = await Promise.all([
      readServiceStatus(),
      databaseCheck(),
      loadSequence(now),
      db.select({ n: count() }).from(pushSubscriptions),
      db.select().from(portalFeeds).where(eq(portalFeeds.active, true)),
      storageState(),
    ])
    const backupFolder = path.resolve(/*turbopackIgnore: true*/ process.env.BACKUP_DIR || 'backups')
    const schedulerOff = process.env.PUSH_REMINDERS === 'off'
    const recorded = records.get('scheduler')?.lastOkAt ?? null
    const memory = lastSchedulerPass()
    const lastRun = memory && (!recorded || memory > recorded) ? memory : recorded
    const deviceCount = Number(devices[0]?.n ?? 0)

    const checks: HealthCheck[] = [
      database,
      isFirebaseServerConfigured()
        ? { id: 'sign-in', name: 'Sign-in (Firebase)', state: 'ok', summary: 'Set up' }
        : {
            id: 'sign-in',
            name: 'Sign-in (Firebase)',
            state: 'problem',
            summary: 'Firebase settings are missing: nobody can sign in',
            fix: 'Add the FIREBASE_* and NEXT_PUBLIC_FIREBASE_* settings.',
          },
      mfaConfigured()
        ? { id: 'mfa', name: 'Two-step sign-in key', state: 'ok', summary: 'Set up' }
        : {
            id: 'mfa',
            name: 'Two-step sign-in key',
            state: 'problem',
            summary: 'MFA_SECRET_KEY is missing or too short: admins can’t finish signing in',
            fix: 'Set MFA_SECRET_KEY (32+ random characters) and restart. Never change it afterwards.',
          },
      serviceCheck({
        id: 'email',
        name: 'Email sending',
        configured: emailConfigured(),
        offSummary: `Not set up (missing ${missingEmailSettings().join(', ')}): the Email button opens the email app`,
        offFix: 'Add the SMTP settings (see .env.example) to send from the CRM.',
        record: records.get('email'),
        problemFix: 'Check the SMTP settings and password, then Settings → Email → Send me a test email.',
        now,
      }),
      serviceCheck({
        id: 'whatsapp-send',
        name: 'WhatsApp sending',
        configured: whatsappConfigured(),
        offSummary: 'Not set up: the WhatsApp button opens WhatsApp on the device',
        offFix: 'Add the WHATSAPP_* settings (see .env.example) to send from the CRM.',
        record: records.get('whatsapp-send'),
        problemFix: 'Check WHATSAPP_TOKEN hasn’t expired and the opening template is approved.',
        now,
      }),
      serviceCheck({
        id: 'whatsapp-webhook',
        name: 'WhatsApp replies',
        configured: whatsappConfigured(),
        offSummary: 'Not set up',
        offFix: 'Set up WhatsApp sending and the webhook in the Meta app.',
        record: records.get('whatsapp-webhook'),
        okSummary: (last) => (last ? `Last update from WhatsApp ${ago(last, now)}` : 'Set up, nothing received yet'),
        problemFix: 'Check WHATSAPP_APP_SECRET and the webhook address in the Meta app.',
        now,
      }),
      serviceCheck({
        id: 'push',
        name: 'Push notifications',
        configured: pushConfigured(),
        offSummary: 'Not set up: no reminders on phones',
        offFix: 'Run npm run push:keys and add the VAPID settings.',
        record: records.get('push'),
        okSummary: (last) =>
          `${deviceCount} device${deviceCount === 1 ? '' : 's'} signed up${last ? ` · last sent ${ago(last, now)}` : ''}`,
        problemFix: 'Usually one old device; if it keeps happening, check VAPID_SUBJECT and the keys.',
        now,
      }),
      schedulerOff
        ? { id: 'scheduler', name: 'Reminder timer', state: 'off', summary: 'Turned off (PUSH_REMINDERS=off)', fix: 'Remove PUSH_REMINDERS=off and restart.' }
        : schedulerCheck(lastRun, true, now),
      sequence.on
        ? serviceCheck({
            id: 'follow-ups',
            name: 'Automatic follow-ups',
            configured: true,
            offSummary: '',
            offFix: '',
            record: records.get('follow-ups'),
            okSummary: (last) =>
              `On: day ${sequence.steps.map((step) => step.day).join(', ')}${last ? ` · checked ${ago(last, now)}` : ''}`,
            problemFix: 'Check the server log for “runFollowUps”.',
            now,
          })
        : { id: 'follow-ups', name: 'Automatic follow-ups', state: 'off', summary: 'Turned off', fix: 'Settings → Follow-ups.' },
      ...PORTALS.map((portal) => {
        const feed = feeds.find((item) => item.portal === portal)
        return portalCheck(PORTAL_NAMES[portal], feed ? { lastReadAt: feed.lastReadAt, createdAt: feed.createdAt } : null, now)
      }),
      backupCheck(await latestBackup(backupFolder), backupFolder, now),
      storageCheck(storage),
    ]
    return { ok: true, data: { checkedISO: now.toISOString(), checks: sortChecks(checks) } }
  } catch (error) {
    logError('systemHealthAction', error, { userId: user.id })
    return fail('System health could not be checked.')
  }
}
