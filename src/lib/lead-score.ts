// Hot lead score: 0–100 from how far along the lead is, how recently the client
// replied, viewings, budget and how long since anyone was in touch. Used to put
// the best prospects first in the leads list and My day. Pure (client-safe,
// unit-tested); every point comes with a reason the agent can read.

import type { Lead } from '@/data/mockData'
import type { ViewingItem } from '@/lib/crm-types'
import { formatBudget, toAED } from '@/lib/money'

export type ScoreLabel = 'Hot' | 'Warm' | 'Cold'
export type LeadScore = { score: number; label: ScoreLabel; reasons: string[] }

export const HOT_FROM = 60
export const WARM_FROM = 35

const DAY = 24 * 60 * 60 * 1000
const STAGE_POINTS: Partial<Record<Lead['stage'], number>> = { New: 10, Contacted: 15, Qualified: 25, Viewing: 32, Negotiation: 40 }

export const scoreLabel = (score: number): ScoreLabel => (score >= HOT_FROM ? 'Hot' : score >= WARM_FROM ? 'Warm' : 'Cold')

const daysSince = (iso: string | null | undefined, now: number) => (iso ? (now - new Date(iso).getTime()) / DAY : null)
const ago = (days: number) => (days < 1 ? 'today' : days < 2 ? 'yesterday' : `${Math.floor(days)} days ago`)

/**
 * The score for an open lead, or null for Won and Lost. `viewings` may hold
 * everyone's viewings; only this lead's count.
 */
export function leadScore(
  lead: Pick<Lead, 'id' | 'stage' | 'budget' | 'currency' | 'createdAtISO' | 'lastContactedISO' | 'lastReplyISO' | 'missedCalls'>,
  viewings: Pick<ViewingItem, 'leadId' | 'status' | 'scheduledAt'>[] = [],
  now = new Date(),
): LeadScore | null {
  const base = STAGE_POINTS[lead.stage]
  if (base === undefined) return null
  const at = now.getTime()
  const reasons: string[] = []
  let score = base
  reasons.push(`${lead.stage} stage`)

  // The client answered recently: the strongest sign.
  const replied = daysSince(lead.lastReplyISO, at)
  if (replied !== null) {
    const points = replied <= 3 ? 25 : replied <= 7 ? 18 : replied <= 14 ? 10 : replied <= 30 ? 5 : 0
    if (points) {
      score += points
      reasons.push(`Replied ${ago(replied)}`)
    }
  }

  const mine = viewings.filter((viewing) => String(viewing.leadId) === String(lead.id))
  if (mine.some((viewing) => viewing.status === 'scheduled' && new Date(viewing.scheduledAt).getTime() > at)) {
    score += 15
    reasons.push('Viewing booked')
  } else if (mine.some((viewing) => viewing.status === 'completed')) {
    score += 10
    reasons.push('Has viewed a property')
  }

  const budget = toAED(lead.budget || 0, lead.currency)
  const budgetPoints = budget >= 5_000_000 ? 15 : budget >= 2_000_000 ? 11 : budget >= 1_000_000 ? 7 : budget > 0 ? 3 : 0
  if (budgetPoints) {
    score += budgetPoints
    reasons.push(`Budget ${formatBudget(lead.budget, lead.currency)}`)
  }

  // A new portal lead is hottest in its first day: call it now.
  const age = daysSince(lead.createdAtISO, at)
  if (lead.stage === 'New' && !lead.lastContactedISO && age !== null && age <= 1) {
    score += 10
    reasons.push('Arrived in the last 24 hours')
  }

  const quiet = daysSince(lead.lastContactedISO ?? lead.createdAtISO, at)
  if (quiet !== null && quiet > 7) {
    const penalty = quiet > 21 ? 15 : quiet > 14 ? 10 : 5
    score -= penalty
    reasons.push(`No contact for ${Math.floor(quiet)} days`)
  }
  if ((lead.missedCalls ?? 0) >= 3) {
    score -= 10
    reasons.push(`${lead.missedCalls} unanswered calls in a row`)
  }

  const final = Math.max(0, Math.min(100, Math.round(score)))
  return { score: final, label: scoreLabel(final), reasons }
}

/** Scores for many leads at once (by id), for sorting. */
export function scoreMap(leads: Lead[], viewings: ViewingItem[], now = new Date()) {
  const map = new Map<string, LeadScore>()
  for (const lead of leads) {
    const score = leadScore(lead, viewings, now)
    if (score) map.set(String(lead.id), score)
  }
  return map
}

/** Hottest first; Won and Lost (no score) last, otherwise the order is kept. */
export function byScore<T extends { id: string | number }>(items: T[], scores: Map<string, LeadScore>): T[] {
  return items
    .map((item, index) => ({ item, index, score: scores.get(String(item.id))?.score ?? -1 }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ item }) => item)
}
