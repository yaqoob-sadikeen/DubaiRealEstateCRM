'use server'

// Server Actions for know-your-customer (KYC) records.

import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { ID_TYPES, kycRecords, RISK_LEVELS } from '@/db/schema'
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
import { KYC_KEYS, validateIdDetails } from '@/lib/compliance'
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
  /** The ID document; leave out to keep what is saved. */
  id?: {
    idType: string | null
    idNumber: string
    idExpiry: string
    dateOfBirth: string
    idNationality: string
  }
}

export async function saveKycAction(leadId: Lead['id'], input: KycInput): Promise<ActionResult<KycRecord>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const riskLevel = input.riskLevel ? cleanText(input.riskLevel, 10) : null
  if (riskLevel !== null && !oneOf(RISK_LEVELS, riskLevel)) return fail('Choose low, medium or high risk.')
  if (!Array.isArray(input.checks)) return fail('The checklist could not be read.')
  const idDetails = input.id ? validateIdDetails(input.id, ID_TYPES) : null
  if (idDetails && !idDetails.ok) return fail(idDetails.error)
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
      ...(idDetails?.ok
        ? {
            idType: idDetails.data.idType,
            idNumber: idDetails.data.idNumber || null,
            idExpiry: idDetails.data.idExpiry || null,
            dateOfBirth: idDetails.data.dateOfBirth || null,
            idNationality: idDetails.data.idNationality || null,
          }
        : {}),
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
    // The ID type is recorded; the number and dates never go into the audit log.
    if (idDetails?.ok) {
      const id = idDetails.data
      if (before.idType !== id.idType) changes.idType = [before.idType, id.idType]
      if (
        before.idNumber !== id.idNumber ||
        before.idExpiry !== id.idExpiry ||
        before.dateOfBirth !== id.dateOfBirth ||
        before.idNationality !== id.idNationality
      )
        changes.idDetails = ['…', '…']
    }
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
