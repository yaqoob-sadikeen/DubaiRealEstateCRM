// Finding and merging duplicate leads. Pure (client-safe, unit-tested): the
// screens use it to spot duplicates and, for demo logins, to merge in the browser;
// the server applies the same field rules in merge-actions.ts.

import type { Lead, Stage } from '@/data/mockData'
import { phoneKey } from '@/lib/phone'

/** Other leads with the same phone/WhatsApp number (last 9 digits) or email. */
export function duplicatesOf(lead: Lead, leads: Lead[]): Lead[] {
  const keys = new Set([phoneKey(lead.phone), phoneKey(lead.whatsapp ?? '')].filter(Boolean) as string[])
  const email = lead.email.trim().toLowerCase()
  return leads.filter((other) => {
    if (String(other.id) === String(lead.id)) return false
    const otherKeys = [phoneKey(other.phone), phoneKey(other.whatsapp ?? '')].filter(Boolean) as string[]
    return otherKeys.some((key) => keys.has(key)) || (email !== '' && other.email.trim().toLowerCase() === email)
  })
}

/** Why two leads look like the same person: "Same phone" / "Same email" / both. */
export function duplicateReason(lead: Lead, other: Lead) {
  const keys = new Set([phoneKey(lead.phone), phoneKey(lead.whatsapp ?? '')].filter(Boolean) as string[])
  const phone = [phoneKey(other.phone), phoneKey(other.whatsapp ?? '')].some((key) => key && keys.has(key))
  const email = lead.email.trim() !== '' && lead.email.trim().toLowerCase() === other.email.trim().toLowerCase()
  return phone && email ? 'Same phone and email' : phone ? 'Same phone number' : 'Same email'
}

const RANK: Record<Stage, number> = { New: 0, Contacted: 1, Qualified: 2, Viewing: 3, Negotiation: 4, Won: 5, Lost: -1 }

/**
 * The stage after a merge: Won when either lead has a live deal, else the
 * furthest open stage; Lost only when both were lost.
 */
export function mergedStage(keep: Stage, duplicate: Stage, hasLiveDeal: boolean): Stage {
  // A lead is Won only while it has a live deal (see syncLeadStage).
  if (hasLiveDeal) return 'Won'
  if (keep === 'Won') keep = 'Negotiation'
  if (duplicate === 'Won') duplicate = 'Negotiation'
  if (keep === 'Lost' && duplicate === 'Lost') return 'Lost'
  if (keep === 'Lost') return duplicate
  if (duplicate === 'Lost') return keep
  return RANK[duplicate] > RANK[keep] ? duplicate : keep
}

/** Text fields filled from the duplicate when the kept lead has them empty. */
export const FILLED_FIELDS = ['email', 'whatsapp', 'nationality', 'residence', 'language', 'area', 'bedrooms', 'sourceDetail'] as const

const empty = (value: unknown) =>
  value === null || value === undefined || value === '' || value === 'Not specified' || value === 0

/** The kept lead as the screens show it after merging (demo logins). */
export function mergeScreenLeads(keep: Lead, duplicate: Lead, hasLiveDeal = false): Lead {
  const merged: Lead = { ...keep }
  for (const field of FILLED_FIELDS) {
    if (empty(merged[field]) && !empty(duplicate[field])) (merged as Record<string, unknown>)[field] = duplicate[field]
  }
  if (empty(merged.budget) && !empty(duplicate.budget)) {
    merged.budget = duplicate.budget
    merged.budgetMin = duplicate.budgetMin
    merged.currency = duplicate.currency
  }
  if (!merged.nextFollowUpISO && duplicate.nextFollowUpISO) {
    merged.nextFollowUpISO = duplicate.nextFollowUpISO
    merged.nextFollowUp = duplicate.nextFollowUp
  }
  merged.goldenVisa = keep.goldenVisa || duplicate.goldenVisa
  merged.stage = mergedStage(keep.stage, duplicate.stage, hasLiveDeal)
  if (merged.stage !== 'Lost') merged.lostReason = null
  const later = (a?: string | null, b?: string | null) => (!a ? (b ?? null) : !b ? a : a > b ? a : b)
  const earlier = (a?: string | null, b?: string | null) => (!a ? (b ?? null) : !b ? a : a < b ? a : b)
  merged.lastContactedISO = later(keep.lastContactedISO, duplicate.lastContactedISO)
  merged.lastReplyISO = later(keep.lastReplyISO, duplicate.lastReplyISO)
  merged.firstContactISO = earlier(keep.firstContactISO, duplicate.firstContactISO)
  return merged
}

/** Timeline note on the kept lead. */
export const mergeNoteText = (duplicate: Pick<Lead, 'name' | 'source'>) =>
  `Merged with the duplicate lead ${duplicate.name} (${duplicate.source}). Its history, tasks, documents, viewings and deals are now on this lead; the duplicate is archived.`
