'use server'

// Server Actions for know-your-customer (KYC) records.

import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { kycRecords, RISK_LEVELS } from '@/db/schema'
import {
  fail,
  findLeadInScope,
  NOT_AVAILABLE,
  SESSION_EXPIRED,
  throttle,
  type ActionResult,
} from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { KYC_KEYS } from '@/lib/compliance'
import { loadKyc } from '@/lib/crm-data'
import type { KycRecord } from '@/lib/crm-types'
import { cleanText, oneOf } from '@/lib/lead-validation'
import { logError } from '@/lib/log'
import type { Lead } from '@/data/mockData'

export type KycInput = {
  /** Keys of the ticked checks; the server records when and by whom. */
  checks: string[]
  riskLevel: string | null
  sourceOfFunds: string
  pepMatch: boolean
  sanctionsMatch: boolean
}

export async function saveKycAction(leadId: Lead['id'], input: KycInput): Promise<ActionResult<KycRecord>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const riskLevel = input.riskLevel ? cleanText(input.riskLevel, 10) : null
  if (riskLevel !== null && !oneOf(RISK_LEVELS, riskLevel)) return fail('Choose low, medium or high risk.')
  if (!Array.isArray(input.checks)) return fail('The checklist could not be read.')
  try {
    const lead = await findLeadInScope(user, leadId)
    if (!lead) return fail(NOT_AVAILABLE)
    const before = await loadKyc(lead.id)
    const now = new Date().toISOString()
    const ticked = new Set(input.checks.filter((key) => (KYC_KEYS as string[]).includes(key)))
    const checks: KycRecord['checks'] = {}
    for (const key of KYC_KEYS) {
      if (ticked.has(key)) checks[key] = before.checks[key] ?? { at: now, by: user.name }
    }
    const values = {
      checks,
      riskLevel,
      sourceOfFunds: cleanText(input.sourceOfFunds, 300) || null,
      pepMatch: input.pepMatch === true,
      sanctionsMatch: input.sanctionsMatch === true,
      updatedById: user.id,
    }
    await db
      .insert(kycRecords)
      .values({ leadId: lead.id, ...values })
      .onDuplicateKeyUpdate({ set: values })

    // Record what changed (never the source-of-funds text itself).
    const changes: Record<string, [unknown, unknown]> = {}
    const added = KYC_KEYS.filter((key) => checks[key] && !before.checks[key])
    const removed = KYC_KEYS.filter((key) => !checks[key] && before.checks[key])
    if (added.length || removed.length) changes.checks = [Object.keys(before.checks).length, Object.keys(checks).length]
    if (before.riskLevel !== riskLevel) changes.riskLevel = [before.riskLevel, riskLevel]
    if (before.pepMatch !== values.pepMatch) changes.pepMatch = [before.pepMatch, values.pepMatch]
    if (before.sanctionsMatch !== values.sanctionsMatch) changes.sanctionsMatch = [before.sanctionsMatch, values.sanctionsMatch]
    if ((before.sourceOfFunds || null) !== values.sourceOfFunds) changes.sourceOfFunds = ['…', '…']
    if (Object.keys(changes).length) {
      const parts = [
        ...added.map((key) => `+${key}`),
        ...removed.map((key) => `-${key}`),
        ...Object.keys(changes).filter((key) => key !== 'checks'),
      ]
      await audit({
        actor: user,
        action: 'lead.kyc',
        entityType: 'lead',
        entityId: lead.id,
        teamId: lead.teamId,
        summary: `Updated KYC for ${lead.name} (${parts.join(', ')})`,
        changes,
      })
    }
    return { ok: true, data: await loadKyc(lead.id) }
  } catch (error) {
    logError('saveKycAction', error, { userId: user.id })
    return fail('The KYC checks could not be saved.')
  }
}
