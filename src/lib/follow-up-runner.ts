import 'server-only'

// Runs the automatic follow-up sequence (rules in src/lib/follow-up-sequence.ts)
// from the every-minute timer in src/lib/push-scheduler.ts. Each step is claimed
// in follow_up_runs first (unique per lead and step), so it happens once even if
// two servers run.

import { and, eq, gt, gte, inArray, isNotNull, isNull, notInArray, or } from 'drizzle-orm'
import { db } from '@/db'
import { activities, crmTasks, followUpRuns, leads, users, workspaceSettings, type DbUser } from '@/db/schema'
import { audit } from '@/lib/audit'
import { firstContactByLead, lastReplyByLead } from '@/lib/lead-contact-queries'
import { emailConfigured, sendEmail } from '@/lib/email'
import { loadEmailTemplates } from '@/lib/email-template-store'
import { fillEmailTemplate, validEmail } from '@/lib/email-templates'
import {
  cleanSequence,
  DEFAULT_SEQUENCE,
  dueStep,
  reminderTitle,
  STOPPED,
  withinSendingHours,
  type FollowUpSequence,
  type SequenceStep,
} from '@/lib/follow-up-sequence'
import { logError } from '@/lib/log'
import { recordServiceError, recordServiceOk } from '@/lib/service-status'

export const SEQUENCE_KEY = 'follow_up_sequence'
/** Leads handled per pass (the rest wait a minute). */
const BATCH = 50

/** The saved sequence; the first time, the default one, starting from now. */
export async function loadSequence(now: Date = new Date()): Promise<FollowUpSequence> {
  const [row] = await db
    .select({ value: workspaceSettings.value })
    .from(workspaceSettings)
    .where(eq(workspaceSettings.key, SEQUENCE_KEY))
    .limit(1)
  if (row) {
    const cleaned = cleanSequence(row.value)
    if (cleaned.ok) return cleaned.sequence
  }
  const sequence = { ...DEFAULT_SEQUENCE, since: now.toISOString() }
  await db
    .insert(workspaceSettings)
    .values({ key: SEQUENCE_KEY, value: sequence })
    .onDuplicateKeyUpdate({ set: { key: SEQUENCE_KEY } })
  return sequence
}

export async function saveSequence(sequence: FollowUpSequence, user: DbUser) {
  await db
    .insert(workspaceSettings)
    .values({ key: SEQUENCE_KEY, value: sequence, updatedById: user.id })
    .onDuplicateKeyUpdate({ set: { value: sequence, updatedById: user.id, updatedAt: new Date() } })
}

/** Step ids already done (and "stopped") per lead. */
export async function runsByLead(leadIds: string[]) {
  const map = new Map<string, Set<string>>()
  if (!leadIds.length) return map
  const rows = await db
    .select({ leadId: followUpRuns.leadId, step: followUpRuns.step })
    .from(followUpRuns)
    .where(inArray(followUpRuns.leadId, leadIds))
  for (const row of rows) {
    if (!map.has(row.leadId)) map.set(row.leadId, new Set())
    map.get(row.leadId)!.add(row.step)
  }
  return map
}

const isDuplicate = (error: unknown) =>
  (error as { code?: string })?.code === 'ER_DUP_ENTRY' || (error as { cause?: { code?: string } })?.cause?.code === 'ER_DUP_ENTRY'

/** Claims a step for a lead; false when another pass already did. */
async function claim(leadId: string, step: string, outcome: string) {
  try {
    await db.insert(followUpRuns).values({ leadId, step, outcome })
    return true
  } catch (error) {
    if (isDuplicate(error)) return false
    throw error
  }
}

const setOutcome = (leadId: string, step: string, outcome: string) =>
  db
    .update(followUpRuns)
    .set({ outcome })
    .where(and(eq(followUpRuns.leadId, leadId), eq(followUpRuns.step, step)))

type Candidate = {
  lead: typeof leads.$inferSelect
  first: Date | null
  replied: Date | null
}

/** Whether the agent already planned something: a follow-up or an open task still to come. */
async function alreadyPlanned(lead: Candidate['lead'], now: Date) {
  if (lead.nextFollowUp && lead.nextFollowUp.getTime() > now.getTime()) return true
  const [task] = await db
    .select({ id: crmTasks.id })
    .from(crmTasks)
    .where(and(eq(crmTasks.leadId, lead.id), eq(crmTasks.status, 'open'), gt(crmTasks.dueAt, now)))
    .limit(1)
  return Boolean(task)
}

async function remind(lead: Candidate['lead'], step: SequenceStep, now: Date) {
  if (!lead.assignedAgentId) return 'skipped'
  if (await alreadyPlanned(lead, now)) return 'skipped'
  // Due in an hour: the usual task reminder reaches the agent's phone 15 minutes before.
  const dueAt = new Date(Math.ceil((now.getTime() + 60 * 60_000) / (5 * 60_000)) * 5 * 60_000)
  await db.insert(crmTasks).values({
    title: reminderTitle(step, lead.name),
    leadId: lead.id,
    assigneeId: lead.assignedAgentId,
    teamId: lead.teamId,
    dueAt,
    status: 'open',
  })
  return 'reminder'
}

async function email(lead: Candidate['lead'], step: SequenceStep, now: Date) {
  const to = (lead.email ?? '').trim()
  if (!emailConfigured() || !to || !validEmail(to) || !lead.assignedAgentId) return remind(lead, step, now)
  const [agent] = await db.select().from(users).where(eq(users.id, lead.assignedAgentId)).limit(1)
  const template = (await loadEmailTemplates()).find((item) => item.id === step.templateId)
  if (!agent || !template) return remind(lead, step, now)
  const { subject, body } = fillEmailTemplate(template, { client: lead.name, agent: agent.name })
  const sent = await sendEmail({ to, subject, text: body, fromName: agent.name, replyTo: agent.email })
  if (!sent.ok) return remind(lead, step, now)
  await db.insert(activities).values({
    summary: `Automatic follow-up email to ${lead.name}`.slice(0, 200),
    type: 'email',
    notes: `Sent automatically (day ${step.day} follow-up). Subject: ${subject}\n\n${body}`.slice(0, 5000),
    occurredAt: now,
    leadId: lead.id,
    authorId: null,
    teamId: lead.teamId,
  })
  await audit({
    actor: { name: 'Automatic' },
    action: 'email.send',
    entityType: 'lead',
    entityId: lead.id,
    teamId: lead.teamId,
    summary: `Sent an automatic follow-up email to ${lead.name} (day ${step.day})`,
  })
  return 'email'
}

/** One pass: runs the steps that are due. Returns how many leads were followed up. */
export async function runFollowUps(now: Date = new Date()): Promise<number> {
  try {
    const sequence = await loadSequence(now)
    if (!sequence.on || !withinSendingHours(now)) return 0
    const firstDay = Math.min(...sequence.steps.map((step) => step.day))
    const since = sequence.since ? new Date(sequence.since) : now
    const candidates: Candidate[] = (
      await db
        .select({ lead: leads, first: firstContactByLead.first, replied: lastReplyByLead.replied })
        .from(leads)
        .innerJoin(firstContactByLead, eq(firstContactByLead.leadId, leads.id))
        .leftJoin(lastReplyByLead, eq(lastReplyByLead.leadId, leads.id))
        .where(
          and(
            isNull(leads.archivedAt),
            notInArray(leads.stage, ['won', 'lost']),
            isNotNull(leads.assignedAgentId),
            gte(firstContactByLead.first, since),
            or(isNull(lastReplyByLead.replied), gt(firstContactByLead.first, lastReplyByLead.replied)),
          ),
        )
        .limit(2000)
    )
      .map((row) => ({
        lead: row.lead,
        first: row.first ? new Date(row.first as unknown as string) : null,
        replied: row.replied ? new Date(row.replied as unknown as string) : null,
      }))
      .filter((row) => row.first && now.getTime() - row.first.getTime() >= firstDay * 24 * 60 * 60 * 1000)
    if (!candidates.length) {
      void recordServiceOk('follow-ups', now)
      return 0
    }
    const runs = await runsByLead(candidates.map((row) => row.lead.id))
    let handled = 0
    for (const row of candidates) {
      if (handled >= BATCH) break
      const done = runs.get(row.lead.id) ?? new Set<string>()
      if (done.has(STOPPED)) continue
      const due = dueStep(sequence, { stage: row.lead.stage, firstContact: row.first, lastReply: row.replied }, done, now)
      if (!due) continue
      for (const skipped of due.skipped) await claim(row.lead.id, skipped.id, 'skipped')
      if (!(await claim(row.lead.id, due.step.id, 'pending'))) continue
      try {
        const outcome = due.step.action === 'email' ? await email(row.lead, due.step, now) : await remind(row.lead, due.step, now)
        await setOutcome(row.lead.id, due.step.id, outcome)
        handled++
      } catch (error) {
        await setOutcome(row.lead.id, due.step.id, 'failed')
        throw error
      }
    }
    void recordServiceOk('follow-ups', now)
    return handled
  } catch (error) {
    logError('runFollowUps', error)
    void recordServiceError('follow-ups', 'Automatic follow-ups stopped with an error (see the server log for “runFollowUps”).', now)
    return 0
  }
}
