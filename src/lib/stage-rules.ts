// Automatic stage changes: what moves a lead forward through the pipeline.
// Pure (client-safe, unit-tested) so the server and the demo logins share it.
// Leads only ever move forward, and never into or out of Won / Lost: a lead is
// won by converting it into a deal, and lost only when someone says so.

import type { Lead, Stage } from '@/data/mockData'
import type { LeadActivity } from '@/lib/crm-types'

export const PIPELINE: readonly Stage[] = ['New', 'Contacted', 'Qualified', 'Viewing', 'Negotiation', 'Won', 'Lost']
export const COLD_MISSED_CALLS = 3
export const COLD_AFTER_DAYS = 21
const RANK: Record<Stage, number> = { New: 0, Contacted: 1, Qualified: 2, Viewing: 3, Negotiation: 4, Won: 5, Lost: 5 }

export const STAGE_RULES = [
  {
    key: 'contacted',
    label: 'New → Contacted',
    description: 'When a call, WhatsApp, email or meeting is logged, or a WhatsApp message is sent or received.',
  },
  {
    key: 'qualified',
    label: 'Contacted → Qualified',
    description:
      'When the lead has a budget and a preferred area or bedrooms, and you have spoken with the client (an answered call, a meeting, a viewing or a WhatsApp reply).',
  },
  { key: 'viewing', label: '→ Viewing', description: 'When a viewing is booked.' },
  {
    key: 'negotiation',
    label: 'Viewing → Negotiation',
    description: 'When a viewing or a call ends with “Making an offer”.',
  },
  {
    key: 'cold',
    label: 'Going-cold reminders',
    description: `Open leads with ${COLD_MISSED_CALLS} unanswered calls in a row, or no contact for ${COLD_AFTER_DAYS} days, are listed in My day with a “Still interested?” prompt.`,
  },
] as const

export type StageRuleKey = (typeof STAGE_RULES)[number]['key']
export type StageRuleSettings = Record<StageRuleKey, boolean>

export const DEFAULT_STAGE_RULES: StageRuleSettings = {
  contacted: true,
  qualified: true,
  viewing: true,
  negotiation: true,
  cold: true,
}

/** Settings as stored (or sent by a form), with every rule present; unknown keys dropped. */
export function normalizeStageRules(value: unknown): StageRuleSettings {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const rules = { ...DEFAULT_STAGE_RULES }
  for (const { key } of STAGE_RULES) if (typeof input[key] === 'boolean') rules[key] = input[key] as boolean
  return rules
}

// --- What happened ------------------------------------------------------------

/** Call results the phone's "How did the call go?" prompt writes at the start of the notes. */
const UNANSWERED = /^(no answer|call back later)\b/i
const WRONG_NUMBER = /^wrong number\b/i
const OFFER = /^making an offer\b/i

export type CallResult = 'answered' | 'unanswered' | 'wrong-number'

/** A logged call counts as a conversation unless its notes start with one of the "not reached" results. */
export function callResult(notes: string): CallResult {
  const text = notes.trim()
  if (WRONG_NUMBER.test(text)) return 'wrong-number'
  if (UNANSWERED.test(text)) return 'unanswered'
  return 'answered'
}

export type StageEvent =
  /** A call, WhatsApp, email or meeting; `twoWay` when the client actually took part. */
  | { kind: 'contact'; twoWay: boolean; reason: string }
  /** A logged call nobody answered (counts towards going cold, moves nothing). */
  | { kind: 'missed-call'; reason: string }
  | { kind: 'viewing-booked'; reason: string }
  /** A viewing that took place without an offer: a conversation, nothing more. */
  | { kind: 'viewing-done'; reason: string }
  | { kind: 'offer'; reason: string }
  /** The budget, area or bedrooms were filled in. */
  | { kind: 'details'; reason: string }

/** The event for an activity logged by hand, or null when it says nothing about contact (a note). */
export function activityEvent(type: string, notes: string): StageEvent | null {
  switch (type) {
    case 'call': {
      const result = callResult(notes)
      if (result === 'wrong-number') return null
      if (result === 'unanswered') return { kind: 'missed-call', reason: 'call not answered' }
      if (OFFER.test(notes.trim())) return { kind: 'offer', reason: 'call: making an offer' }
      return { kind: 'contact', twoWay: true, reason: 'call logged' }
    }
    case 'meeting':
      return { kind: 'contact', twoWay: true, reason: 'meeting logged' }
    case 'viewing':
      return { kind: 'viewing-done', reason: 'viewing logged' }
    case 'whatsapp':
      return { kind: 'contact', twoWay: false, reason: 'WhatsApp logged' }
    case 'email':
      return { kind: 'contact', twoWay: false, reason: 'email logged' }
    default:
      return null
  }
}

/** Whether the event shows the client took part (resets the unanswered-call count). */
export const isConversation = (event: StageEvent) =>
  (event.kind === 'contact' && event.twoWay) || event.kind === 'viewing-done' || event.kind === 'offer'

// --- Where it goes --------------------------------------------------------------

export type LeadFacts = {
  stage: Stage
  budget: number | null | undefined
  area: string | null | undefined
  bedrooms: string | null | undefined
}

const filled = (value: string | null | undefined) => {
  const text = (value ?? '').trim()
  return text !== '' && text.toLowerCase() !== 'not specified'
}

/** A budget plus a preferred area or bedrooms: enough to start matching properties. */
export const hasQualifyingDetails = (lead: LeadFacts) =>
  (lead.budget ?? 0) > 0 && (filled(lead.area) || filled(lead.bedrooms))

/**
 * The stage the lead moves to after `event`, or null to leave it. `talked` is
 * whether the client had already taken part before (an answered call, a meeting,
 * a viewing or a WhatsApp reply); only needed for the Qualified rule.
 */
export function stageAfter(
  lead: LeadFacts,
  event: StageEvent,
  rules: StageRuleSettings,
  talked = false,
): Stage | null {
  const current = lead.stage
  if (current === 'Won' || current === 'Lost') return null
  let target: Stage = current
  const forward = (stage: Stage, on: boolean) => {
    if (on && RANK[stage] > RANK[target]) target = stage
  }

  if (event.kind === 'contact' || event.kind === 'offer' || event.kind === 'viewing-done') {
    forward('Contacted', rules.contacted)
  }
  const conversation = talked || isConversation(event)
  if (event.kind !== 'missed-call' && conversation && hasQualifyingDetails(lead)) {
    forward('Qualified', rules.qualified)
  }
  if (event.kind === 'viewing-booked') forward('Viewing', rules.viewing)
  if (event.kind === 'offer') forward('Negotiation', rules.negotiation)
  return target === current ? null : target
}

/** Timeline text for an automatic move: "Moved to Viewing automatically: viewing booked." */
export const stageNoteText = (stage: Stage, reason: string) => `Moved to ${stage} automatically: ${reason}.`
export const STAGE_NOTE_SUMMARY = 'Stage changed automatically'
export const AUTOMATIC_AUTHOR = 'Automatic'

/** What the server did to the lead after an event, for the screens to show straight away. */
export type LeadAutomation = {
  /** The new stage, when the lead moved. */
  stage?: Stage
  /** The timeline entry recording the move. */
  note?: LeadActivity
  /** Unanswered calls in a row after the event. */
  missedCalls?: number
  /** When the client took part, if the event was a conversation (for the hot lead score). */
  repliedAt?: string
}

/** The lead as the screens should show it after the server's automatic changes. */
export function withAutomation<T extends Pick<Lead, 'stage' | 'missedCalls'> & { lastReplyISO?: string | null }>(
  lead: T,
  automation?: LeadAutomation,
): T {
  if (!automation) return lead
  const replied = automation.repliedAt
  return {
    ...lead,
    ...(automation.stage ? { stage: automation.stage } : {}),
    ...(automation.missedCalls !== undefined ? { missedCalls: automation.missedCalls } : {}),
    ...(replied && (!lead.lastReplyISO || replied > lead.lastReplyISO) ? { lastReplyISO: replied } : {}),
  }
}

// --- Going cold -------------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000

/**
 * Why an open lead looks forgotten ("3 unanswered calls" / "No contact for 24 days"),
 * or null. New leads are left out (My day lists them separately), and so are
 * leads with a follow-up still ahead: someone has already planned the next step.
 */
export function coldReason(
  lead: Pick<Lead, 'stage' | 'missedCalls' | 'lastContactedISO' | 'createdAtISO' | 'nextFollowUpISO'>,
  now = new Date(),
): string | null {
  if (lead.stage === 'New' || lead.stage === 'Won' || lead.stage === 'Lost') return null
  if (lead.nextFollowUpISO && new Date(lead.nextFollowUpISO).getTime() > now.getTime()) return null
  const missed = lead.missedCalls ?? 0
  if (missed >= COLD_MISSED_CALLS) return `${missed} unanswered calls in a row`
  const since = lead.lastContactedISO ?? lead.createdAtISO
  if (!since) return null
  const days = Math.floor((now.getTime() - new Date(since).getTime()) / DAY)
  return days >= COLD_AFTER_DAYS ? `No contact for ${days} days` : null
}

/** The timeline with a newly saved entry and, when the lead moved, the automatic note (newest first). */
export function withTimelineEntries<T extends { occurredAt: string }>(
  list: T[],
  entry: T,
  automation?: { note?: T },
): T[] {
  return [...(automation?.note ? [automation.note] : []), entry, ...list].sort((a, b) =>
    b.occurredAt.localeCompare(a.occurredAt),
  )
}

/** "Call logged" → "Call logged · moved to Contacted". */
export const withStageNotice = (message: string, automation?: LeadAutomation) =>
  automation?.stage ? `${message} · moved to ${automation.stage}` : message
