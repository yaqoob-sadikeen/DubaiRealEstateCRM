'use server'

// Server Actions for email from the CRM: the composer's set-up (templates and
// whether sending is connected), sending to a lead (logged on the timeline) and
// the admin's email settings. The audit log records who emailed whom, never the
// subject or the message.

import { and, count, eq, gte } from 'drizzle-orm'
import { db } from '@/db'
import { activities, auditLog, workspaceSettings } from '@/db/schema'
import { fail, findLeadInScope, NOT_AVAILABLE, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import type { LeadActivity } from '@/lib/crm-types'
import { emailConfigured, emailFrom, missingEmailSettings, sendEmail } from '@/lib/email'
import {
  cleanEmailTemplates,
  cleanSubject,
  DEFAULT_EMAIL_TEMPLATES,
  MAX_EMAIL_BODY_LENGTH,
  validEmail,
  type EmailTemplate,
} from '@/lib/email-templates'
import { logError } from '@/lib/log'
import { rateLimit } from '@/lib/rate-limit'
import { applyStageEvent } from '@/lib/stage-automation'
import type { LeadAutomation } from '@/lib/stage-rules'

const TEMPLATES_KEY = 'email_templates'

async function loadEmailTemplates(): Promise<EmailTemplate[]> {
  const [row] = await db
    .select({ value: workspaceSettings.value })
    .from(workspaceSettings)
    .where(eq(workspaceSettings.key, TEMPLATES_KEY))
    .limit(1)
  const saved = row ? cleanEmailTemplates(row.value) : null
  return saved?.ok && saved.templates.length ? saved.templates : DEFAULT_EMAIL_TEMPLATES
}

/** Keeps line breaks and tabs, drops other control characters. */
const cleanBody = (value: unknown) =>
  typeof value === 'string'
    ? value
        .replace(/\r\n/g, '\n')
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
        .trim()
        .slice(0, MAX_EMAIL_BODY_LENGTH)
    : ''

export type EmailComposerSetup = { enabled: boolean; templates: EmailTemplate[] }

/** What the email composer needs: the company's templates and whether the CRM can send. */
export async function emailComposerAction(): Promise<ActionResult<EmailComposerSetup>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  try {
    return { ok: true, data: { enabled: emailConfigured(), templates: await loadEmailTemplates() } }
  } catch (error) {
    logError('emailComposerAction', error, { userId: user.id })
    return fail('Email templates could not be loaded.')
  }
}

/**
 * Sends an email to the lead from the company address, with the agent's name
 * as the sender and replies going to the agent. Logged on the lead's timeline.
 */
export async function sendEmailAction(
  leadId: string,
  input: { subject: string; body: string },
): Promise<ActionResult<{ activity: LeadActivity; automation: LeadAutomation }>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!emailConfigured()) return fail('Email sending isn’t set up yet. Use “Open email app” instead.')
  const burst = rateLimit(`email:${user.id}`, 20, 60_000)
  if (!burst.ok) return fail(`Too many emails. Please wait ${burst.retryAfterSec} seconds.`)
  const subject = cleanSubject(typeof input?.subject === 'string' ? input.subject : '')
  const body = cleanBody(input?.body)
  if (!subject) return fail('Add a subject.')
  if (!body) return fail('Write a message first.')
  try {
    const lead = await findLeadInScope(user, leadId)
    if (!lead) return fail(NOT_AVAILABLE)
    const to = (lead.email ?? '').trim()
    if (!to || !validEmail(to)) return fail('This lead has no valid email address. Add one on their details first.')
    const result = await sendEmail({ to, subject, text: body, fromName: user.name, replyTo: user.email })
    if (!result.ok) return fail(result.error)
    const activityId = crypto.randomUUID()
    const occurredAt = new Date()
    const notes = `Sent from the CRM. Subject: ${subject}\n\n${body}`.slice(0, 5000)
    await db.insert(activities).values({
      id: activityId,
      summary: `Email to ${lead.name}`.slice(0, 200),
      type: 'email',
      notes,
      occurredAt,
      leadId: lead.id,
      authorId: user.id,
      teamId: lead.teamId,
    })
    await audit({
      actor: user,
      action: 'email.send',
      entityType: 'lead',
      entityId: lead.id,
      teamId: lead.teamId,
      summary: `Sent an email to ${lead.name}`,
    })
    const automation = await applyStageEvent(lead, { kind: 'contact', twoWay: false, reason: 'email sent' }, user, {
      at: occurredAt,
    })
    return {
      ok: true,
      data: {
        activity: { id: activityId, type: 'email', notes, occurredAt: occurredAt.toISOString(), author: user.name },
        automation,
      },
    }
  } catch (error) {
    logError('sendEmailAction', error, { userId: user.id })
    return fail('The email could not be sent. Please try again.')
  }
}

export type EmailSetup = {
  connected: boolean
  /** Which settings are missing (names only, never values). */
  missing: string[]
  /** The address emails come from. */
  from: string
  sentThisWeek: number
  templates: EmailTemplate[]
}

/** Admins: whether email sending is connected (no secrets), and the templates to edit. */
export async function emailSetupAction(): Promise<ActionResult<EmailSetup>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (user.role !== 'admin') return fail('Only administrators can see the email settings.')
  try {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
    const [sent] = await db
      .select({ total: count() })
      .from(auditLog)
      .where(and(eq(auditLog.action, 'email.send'), gte(auditLog.createdAt, since)))
    return {
      ok: true,
      data: {
        connected: emailConfigured(),
        missing: emailConfigured() ? [] : missingEmailSettings(),
        from: emailConfigured() ? emailFrom() : '',
        sentThisWeek: Number(sent?.total ?? 0),
        templates: await loadEmailTemplates(),
      },
    }
  } catch (error) {
    logError('emailSetupAction', error, { userId: user.id })
    return fail('The email settings could not be loaded.')
  }
}

/** Admins: save the company's email templates. */
export async function saveEmailTemplatesAction(input: unknown): Promise<ActionResult<EmailTemplate[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (user.role !== 'admin') return fail('Only administrators can change email templates.')
  const cleaned = cleanEmailTemplates(input)
  if (!cleaned.ok) return fail(cleaned.error)
  try {
    await db
      .insert(workspaceSettings)
      .values({ key: TEMPLATES_KEY, value: cleaned.templates, updatedById: user.id })
      .onDuplicateKeyUpdate({ set: { value: cleaned.templates, updatedById: user.id, updatedAt: new Date() } })
    await audit({
      actor: user,
      action: 'settings.email_templates',
      entityType: 'settings',
      summary: `Saved ${cleaned.templates.length} email template${cleaned.templates.length === 1 ? '' : 's'}`,
    })
    return { ok: true, data: await loadEmailTemplates() }
  } catch (error) {
    logError('saveEmailTemplatesAction', error, { userId: user.id })
    return fail('The templates could not be saved.')
  }
}

/** Admins: send a test email to themselves to check the settings. */
export async function sendTestEmailAction(): Promise<ActionResult<{ to: string }>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (user.role !== 'admin') return fail('Only administrators can send a test email.')
  if (!emailConfigured()) return fail('Email sending isn’t set up yet.')
  const burst = rateLimit(`email-test:${user.id}`, 3, 10 * 60_000)
  if (!burst.ok) return fail(`Please wait ${Math.ceil(burst.retryAfterSec / 60)} minutes before sending another test.`)
  try {
    const result = await sendEmail({
      to: user.email,
      subject: 'Test email from Svish Realty CRM',
      text: `Hello ${user.name},\n\nThis is a test from the CRM. If you can read this, email sending works and clients will see the agent’s name as the sender. Replies go to the agent’s own inbox.\n\nSvish Realty CRM`,
      fromName: user.name,
      replyTo: user.email,
    })
    if (!result.ok) return fail(result.error)
    await audit({ actor: user, action: 'email.test', entityType: 'settings', summary: 'Sent a test email' })
    return { ok: true, data: { to: user.email } }
  } catch (error) {
    logError('sendTestEmailAction', error, { userId: user.id })
    return fail('The test email could not be sent.')
  }
}
