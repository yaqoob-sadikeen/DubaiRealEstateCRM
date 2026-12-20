'use server'

// Reports → Download Excel / Print: the file is made in the browser from the
// figures already on screen (totals only, no client details); the server just
// notes each download in the audit log.

import { fail, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { logError } from '@/lib/log'

const FORMATS = { excel: 'as an Excel file', print: 'to print or save as PDF' } as const

export async function recordReportExportAction(periodLabel: string, format: string): Promise<ActionResult> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!(format in FORMATS)) return fail('Choose Excel or print.')
  // A date range such as "1 – 20 Dec 2026" or "All time": letters, digits, spaces and dashes only.
  const label = String(periodLabel ?? '').slice(0, 60)
  if (!/^[A-Za-z0-9 –-]+$/.test(label)) return fail('Choose a valid period.')
  try {
    await audit({
      actor: user,
      action: 'export.report',
      entityType: 'export',
      summary: `Downloaded the report for ${label} ${FORMATS[format as keyof typeof FORMATS]}`,
    })
    return { ok: true, data: undefined }
  } catch (error) {
    logError('recordReportExportAction', error, { userId: user.id })
    return fail('The download could not be noted.')
  }
}
