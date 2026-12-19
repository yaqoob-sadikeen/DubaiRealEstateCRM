import 'server-only'

// Applies the automatic stage rules (src/lib/stage-rules.ts) when something
// happens on a lead: a call or meeting is logged, a viewing is booked or done,
// a WhatsApp goes out or a reply comes in. Each move is written on the lead's
// timeline and in the audit log. A failure here never fails the action that
// triggered it: the activity is saved either way.

import { and, eq, inArray, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { activities, leads, whatsappMessages, workspaceSettings, type DbUser } from '@/db/schema'
import type { Stage } from '@/data/mockData'
import { audit } from '@/lib/audit'
import { logError } from '@/lib/log'
import {
  AUTOMATIC_AUTHOR,
  STAGE_NOTE_SUMMARY,
  hasQualifyingDetails,
  isConversation,
  normalizeStageRules,
  stageAfter,
  stageNoteText,
  type LeadAutomation,
  type LeadFacts,
  type StageEvent,
  type StageRuleSettings,
} from '@/lib/stage-rules'

const RULES_KEY = 'stage_rules'

type LeadRow = typeof leads.$inferSelect
type DbStage = LeadRow['stage']

const toStage = (stage: DbStage) => (stage.charAt(0).toUpperCase() + stage.slice(1)) as Stage
const toDbStage = (stage: Stage) => stage.toLowerCase() as DbStage

export async function loadStageRules(): Promise<StageRuleSettings> {
  const [row] = await db
    .select({ value: workspaceSettings.value })
    .from(workspaceSettings)
    .where(eq(workspaceSettings.key, RULES_KEY))
    .limit(1)
  return normalizeStageRules(row?.value)
}

export async function saveStageRules(rules: StageRuleSettings, user: DbUser) {
  await db
    .insert(workspaceSettings)
    .values({ key: RULES_KEY, value: rules, updatedById: user.id })
    .onDuplicateKeyUpdate({ set: { value: rules, updatedById: user.id, updatedAt: new Date() } })
}

/** Whether the client has taken part before: an answered call, a meeting, a viewing or a WhatsApp reply. */
async function clientHasTalked(leadId: string) {
  const [activity] = await db
    .select({ id: activities.id })
    .from(activities)
    .where(
      and(
        eq(activities.leadId, leadId),
        or(
          inArray(activities.type, ['meeting', 'viewing']),
          and(
            eq(activities.type, 'call'),
            sql`coalesce(${activities.notes}, '') not regexp '^(no answer|call back later|wrong number)'`,
          ),
        ),
      ),
    )
    .limit(1)
  if (activity) return true
  const [reply] = await db
    .select({ id: whatsappMessages.id })
    .from(whatsappMessages)
    .where(and(eq(whatsappMessages.leadId, leadId), eq(whatsappMessages.direction, 'in')))
    .limit(1)
  return Boolean(reply)
}

/**
 * Applies `event` to the lead: counts unanswered calls and moves the stage
 * forward when a rule says so. `actor` is who caused it (null for a WhatsApp
 * reply); `at` is when it happened, so the timeline note sits right after it.
 */
export async function applyStageEvent(
  lead: LeadRow,
  event: StageEvent,
  actor: DbUser | null,
  options: { at?: Date; rules?: StageRuleSettings } = {},
): Promise<LeadAutomation> {
  const automation: LeadAutomation = {}
  try {
    // Unanswered calls in a row, for going-cold reminders.
    if (event.kind === 'missed-call') {
      await db
        .update(leads)
        .set({ missedCalls: sql`least(${leads.missedCalls} + 1, 999)` })
        .where(eq(leads.id, lead.id))
      automation.missedCalls = Math.min(lead.missedCalls + 1, 999)
    } else if (isConversation(event) && lead.missedCalls > 0) {
      await db.update(leads).set({ missedCalls: 0 }).where(eq(leads.id, lead.id))
      automation.missedCalls = 0
    }
    if (isConversation(event)) automation.repliedAt = (options.at ?? new Date()).toISOString()

    if (lead.stage === 'won' || lead.stage === 'lost') return automation
    const rules = options.rules ?? (await loadStageRules())
    const facts: LeadFacts = { stage: toStage(lead.stage), budget: lead.budget, area: lead.area, bedrooms: lead.bedrooms }
    let target = stageAfter(facts, event, rules)
    // Only look back through the history when that is all Qualified is waiting for.
    const mightQualify =
      rules.qualified &&
      event.kind !== 'missed-call' &&
      !isConversation(event) &&
      hasQualifyingDetails(facts) &&
      ['New', 'Contacted'].includes(target ?? facts.stage)
    if (mightQualify && (await clientHasTalked(lead.id))) target = stageAfter(facts, event, rules, true)
    if (!target) return automation

    // Only if nobody changed the stage in the meantime.
    const [result] = await db
      .update(leads)
      .set({ stage: toDbStage(target) })
      .where(and(eq(leads.id, lead.id), eq(leads.stage, lead.stage)))
    if (result.affectedRows === 0) return automation

    const noteId = crypto.randomUUID()
    const occurredAt = new Date(Math.min((options.at ?? new Date()).getTime() + 1, Date.now() + 1))
    const notes = stageNoteText(target, event.reason)
    await db.insert(activities).values({
      id: noteId,
      summary: STAGE_NOTE_SUMMARY,
      type: 'note',
      notes,
      occurredAt,
      leadId: lead.id,
      authorId: null,
      teamId: lead.teamId,
    })
    await audit({
      actor: actor ?? { name: AUTOMATIC_AUTHOR },
      action: 'lead.update',
      entityType: 'lead',
      entityId: lead.id,
      teamId: lead.teamId,
      summary: `Moved ${lead.name} to ${target} automatically (${event.reason})`,
      changes: { stage: [lead.stage, toDbStage(target)] },
    })
    automation.stage = target
    automation.note = { id: noteId, type: 'note', notes, occurredAt: occurredAt.toISOString(), author: AUTOMATIC_AUTHOR }
  } catch (error) {
    logError('stage-automation', error, { leadId: lead.id, event: event.kind })
  }
  return automation
}
