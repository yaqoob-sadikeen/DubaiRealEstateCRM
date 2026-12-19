'use server'

// The accountant's Excel export (Deals → Export for accountant). Managers get
// their team's deals, the admin everyone's; agents can't export. Each download
// is recorded in the audit log.

import { fail, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { accountingFile, parsePeriod, type AccountingFile } from '@/lib/accounting-export'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { loadDeals } from '@/lib/crm-data'
import { logError } from '@/lib/log'
import { rateLimit } from '@/lib/rate-limit'

export async function accountingExportAction(periodValue: string): Promise<ActionResult<AccountingFile>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (user.role === 'agent') return fail('Only managers and the admin can export the accounts.')
  const period = parsePeriod(periodValue)
  if (!period) return fail('Choose a month or a year.')
  const burst = rateLimit(`export:${user.id}`, 10, 60_000)
  if (!burst.ok) return fail(`Too many downloads. Please wait ${burst.retryAfterSec} seconds.`)
  try {
    const deals = await loadDeals(user, undefined, { limit: 20_000 })
    const file = accountingFile(deals, period, {
      preparedBy: user.name,
      covers: user.role === 'admin' ? 'All teams' : `${user.name}’s team`,
    })
    await audit({
      actor: user,
      action: 'export.accounts',
      entityType: 'export',
      summary: `Downloaded the accounts for ${period.label} (${file.deals} deal${file.deals === 1 ? '' : 's'} closed, ${file.payouts} payout${file.payouts === 1 ? '' : 's'})`,
    })
    return { ok: true, data: file }
  } catch (error) {
    logError('accountingExportAction', error, { userId: user.id })
    return fail('The export could not be made. Please try again.')
  }
}
