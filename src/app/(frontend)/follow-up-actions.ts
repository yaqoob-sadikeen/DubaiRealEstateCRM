'use server'

// Automatic follow-ups (rules in src/lib/follow-up-sequence.ts): the admin sets
// the steps in Settings → Follow-ups; anyone who can open a lead can stop (or
// restart) them for that lead.

import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { followUpRuns } from '@/db/schema'
import { fail, findLeadInScope, NOT_AVAILABLE, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { emailConfigured } from '@/lib/email'
import { loadEmailTemplates } from '@/lib/email-template-store'
import type { EmailTemplate } from '@/lib/email-templates'
import { loadSequence, runsByLead, saveSequence } from '@/lib/follow-up-runner'
import { cleanSequence, STOPPED, type FollowUpSequence } from '@/lib/follow-up-sequence'
import { logError } from '@/lib/log'

export type FollowUpSetup = { sequence: FollowUpSequence; templates: EmailTemplate[]; emailConnected: boolean }

/** Admins: the sequence, with the email templates a step can use. */
export async function followUpSetupAction(): Promise<ActionResult<FollowUpSetup>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (user.role !== 'admin') return fail('Only administrators can change automatic follow-ups.')
  try {
    return {
      ok: true,
      data: { sequence: await loadSequence(), templates: await loadEmailTemplates(), emailConnected: emailConfigured() },
    }
  } catch (error) {
    logError('followUpSetupAction', error, { userId: user.id })
    return fail('The follow-up settings could not be loaded.')
  }
}

export async function saveFollowUpSequenceAction(input: unknown): Promise<ActionResult<FollowUpSequence>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (user.role !== 'admin') return fail('Only administrators can change automatic follow-ups.')
  const cleaned = cleanSequence(input)
  if (!cleaned.ok) return fail(cleaned.error)
  try {
    const before = await loadSequence()
    const templates = await loadEmailTemplates()
    const missing = cleaned.sequence.steps.find(
      (step) => step.action === 'email' && !templates.some((template) => template.id === step.templateId),
    )
    if (missing) return fail(`The email template for day ${missing.day} no longer exists. Choose another.`)
    // Turning it on starts from now: leads contacted while it was off are left alone.
    const since = cleaned.sequence.on && !before.on ? new Date().toISOString() : (before.since ?? new Date().toISOString())
    const sequence: FollowUpSequence = { ...cleaned.sequence, since }
    await saveSequence(sequence, user)
    await audit({
      actor: user,
      action: 'settings.follow_ups',
      entityType: 'settings',
      summary: sequence.on
        ? `Automatic follow-ups on: day ${sequence.steps.map((step) => step.day).join(', ')}`
        : 'Turned automatic follow-ups off',
    })
    return { ok: true, data: sequence }
  } catch (error) {
    logError('saveFollowUpSequenceAction', error, { userId: user.id })
    return fail('The follow-up settings could not be saved.')
  }
}

/** Stops the automatic follow-ups for one lead (or lets them run again). Returns the steps done. */
export async function stopFollowUpsAction(leadId: string, stop: boolean): Promise<ActionResult<string[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  try {
    const lead = await findLeadInScope(user, leadId)
    if (!lead) return fail(NOT_AVAILABLE)
    if (stop) {
      await db.insert(followUpRuns).values({ leadId: lead.id, step: STOPPED, outcome: 'stopped' }).onDuplicateKeyUpdate({
        set: { outcome: 'stopped' },
      })
    } else {
      await db.delete(followUpRuns).where(and(eq(followUpRuns.leadId, lead.id), eq(followUpRuns.step, STOPPED)))
    }
    await audit({
      actor: user,
      action: stop ? 'lead.follow_ups_stop' : 'lead.follow_ups_resume',
      entityType: 'lead',
      entityId: lead.id,
      teamId: lead.teamId,
      summary: `${stop ? 'Stopped' : 'Restarted'} automatic follow-ups for ${lead.name}`,
    })
    return { ok: true, data: [...((await runsByLead([lead.id])).get(lead.id) ?? [])] }
  } catch (error) {
    logError('stopFollowUpsAction', error, { userId: user.id })
    return fail('The automatic follow-ups could not be changed.')
  }
}
