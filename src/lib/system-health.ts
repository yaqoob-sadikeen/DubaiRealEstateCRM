// System health (Settings → System health, the admin only): whether each part of
// the CRM that depends on something outside it is working. Pure wording and
// rules here, shared by the server (health-actions.ts) and the demo logins.

export type HealthState = 'ok' | 'warning' | 'problem' | 'off'

export type HealthCheck = {
  id: string
  name: string
  state: HealthState
  /** One line: what is happening. */
  summary: string
  /** When it last worked and the last problem, if known. */
  lastOkISO?: string | null
  lastErrorISO?: string | null
  lastError?: string | null
  /** What to do about it (shown when it isn't OK). */
  fix?: string
}

export type HealthReport = { checkedISO: string; checks: HealthCheck[] }

export const HEALTH_LABELS: Record<HealthState, string> = {
  ok: 'Working',
  warning: 'Check',
  problem: 'Not working',
  off: 'Not set up',
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
export function ago(iso: string | Date | null | undefined, now: Date = new Date()) {
  if (!iso) return 'never'
  const ms = now.getTime() - new Date(iso).getTime()
  if (ms < MINUTE) return 'just now'
  const unit = (value: number, one: string) => `${value} ${one}${value === 1 ? '' : 's'} ago`
  if (ms < HOUR) return unit(Math.floor(ms / MINUTE), 'minute')
  if (ms < 48 * HOUR) return unit(Math.floor(ms / HOUR), 'hour')
  return unit(Math.floor(ms / (24 * HOUR)), 'day')
}

const iso = (value: Date | null | undefined) => (value ? value.toISOString() : null)

/**
 * A service used now and then (email, WhatsApp, push): off when not set up; not
 * working when the latest thing that happened was a failure.
 */
export function serviceCheck(input: {
  id: string
  name: string
  configured: boolean
  offSummary: string
  offFix: string
  record?: { lastOkAt: Date | null; lastErrorAt: Date | null; lastError: string | null }
  okSummary?: (lastOk: Date | null) => string
  problemFix: string
  now?: Date
}): HealthCheck {
  const now = input.now ?? new Date()
  const record = input.record
  const base = {
    id: input.id,
    name: input.name,
    lastOkISO: iso(record?.lastOkAt),
    lastErrorISO: iso(record?.lastErrorAt),
    lastError: record?.lastError ?? null,
  }
  if (!input.configured) return { ...base, state: 'off', summary: input.offSummary, fix: input.offFix }
  const failedLast =
    record?.lastErrorAt && (!record.lastOkAt || record.lastErrorAt.getTime() > record.lastOkAt.getTime())
  if (failedLast) {
    return {
      ...base,
      state: 'problem',
      summary: `Failed ${ago(record!.lastErrorAt, now)}: ${record!.lastError ?? 'unknown problem'}`,
      fix: input.problemFix,
    }
  }
  const lastOk = record?.lastOkAt ?? null
  return {
    ...base,
    state: 'ok',
    summary: input.okSummary ? input.okSummary(lastOk) : lastOk ? `Last worked ${ago(lastOk, now)}` : 'Set up, not used yet',
  }
}

/** The reminder timer runs every minute: quiet for more than five means it stopped. */
export function schedulerCheck(lastRun: Date | null, needed: boolean, now: Date = new Date()): HealthCheck {
  const base = { id: 'scheduler', name: 'Reminder timer', lastOkISO: iso(lastRun) }
  if (!needed) {
    return {
      ...base,
      state: 'off',
      summary: 'Not running: nothing needs it (push notifications and automatic follow-ups are off)',
    }
  }
  if (!lastRun) {
    return {
      ...base,
      state: 'problem',
      summary: 'Has not run since this server started',
      fix: 'Restart the app. Check PUSH_REMINDERS isn’t set to off.',
    }
  }
  if (now.getTime() - lastRun.getTime() > 5 * MINUTE) {
    return {
      ...base,
      state: 'problem',
      summary: `Last ran ${ago(lastRun, now)} (it should run every minute)`,
      fix: 'Restart the app and check the server log for “pushScheduler” errors.',
    }
  }
  return { ...base, state: 'ok', summary: `Ran ${ago(lastRun, now)} · reminders, morning summary and follow-ups` }
}

/** A daily backup: older than ~a day and a bit is late. */
export function backupCheck(latest: Date | null, folder: string, now: Date = new Date()): HealthCheck {
  const base = { id: 'backup', name: 'Backups', lastOkISO: iso(latest) }
  if (!latest) {
    return {
      ...base,
      state: 'problem',
      summary: `No backups found in ${folder}`,
      fix: 'Run npm run db:backup, and schedule it to run every night. Keep a copy off this server too.',
    }
  }
  if (now.getTime() - latest.getTime() > 26 * HOUR) {
    return {
      ...base,
      state: 'warning',
      summary: `Last backup ${ago(latest, now)}`,
      fix: 'The nightly backup may have stopped. Run npm run db:backup and check the scheduled task.',
    }
  }
  return { ...base, state: 'ok', summary: `Last backup ${ago(latest, now)}` }
}

/** Free space on the disk that holds uploaded documents. */
export function storageCheck(input: { writable: boolean; freeBytes: number | null; totalBytes: number | null }): HealthCheck {
  const base = { id: 'storage', name: 'Document storage' }
  if (!input.writable) {
    return {
      ...base,
      state: 'problem',
      summary: 'Files can’t be saved: the storage folder isn’t writable',
      fix: 'Check STORAGE_DIR exists and the app may write to it.',
    }
  }
  if (input.freeBytes == null || !input.totalBytes) return { ...base, state: 'ok', summary: 'Files can be saved' }
  const gb = input.freeBytes / 1024 ** 3
  const share = input.freeBytes / input.totalBytes
  const free = `${gb >= 10 ? Math.round(gb) : gb.toFixed(1)} GB free (${Math.round(share * 100)}%)`
  if (gb < 2 || share < 0.1) {
    return { ...base, state: 'warning', summary: `Disk almost full: ${free}`, fix: 'Free up space or move STORAGE_DIR to a bigger disk.' }
  }
  return { ...base, state: 'ok', summary: `Files can be saved · ${free}` }
}

/** A portal reads its feed several times a day; two days of silence is worth a look. */
export function portalCheck(
  portal: string,
  feed: { lastReadAt: Date | null; createdAt: Date } | null,
  now: Date = new Date(),
): HealthCheck {
  const base = { id: `portal-${portal}`, name: `${portal} feed`, lastOkISO: iso(feed?.lastReadAt) }
  if (!feed) {
    return { ...base, state: 'off', summary: 'No feed link made', fix: 'Settings → Portal listings → make a link for this portal.' }
  }
  const since = feed.lastReadAt ?? feed.createdAt
  if (now.getTime() - since.getTime() > 48 * HOUR) {
    return {
      ...base,
      state: 'warning',
      summary: feed.lastReadAt ? `Last read by the portal ${ago(feed.lastReadAt, now)}` : 'The portal hasn’t read the link yet',
      fix: 'Check the link is entered in the portal’s listing tool and the site is reachable from the internet.',
    }
  }
  return { ...base, state: 'ok', summary: feed.lastReadAt ? `Read by the portal ${ago(feed.lastReadAt, now)}` : 'Link made today' }
}

/** Worst first, so problems are at the top. */
export function sortChecks(checks: HealthCheck[]) {
  const rank: Record<HealthState, number> = { problem: 0, warning: 1, ok: 2, off: 3 }
  return [...checks].sort((a, b) => rank[a.state] - rank[b.state])
}

/** "2 need attention" / "All working" for the page heading. */
export function healthHeadline(checks: HealthCheck[]) {
  const bad = checks.filter((check) => check.state === 'problem' || check.state === 'warning').length
  return bad ? `${bad} need${bad === 1 ? 's' : ''} attention` : 'Everything set up is working'
}
