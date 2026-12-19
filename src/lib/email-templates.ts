// Email templates and the plain-text → email helpers shared by the composer
// (browser) and the sender (server). Pure: no server imports.

import { fillTemplate, type TemplateValues } from '@/lib/templates'

export type EmailTemplate = { id: string; name: string; subject: string; body: string }

export const MAX_SUBJECT_LENGTH = 200
export const MAX_EMAIL_BODY_LENGTH = 10_000
export const MAX_EMAIL_TEMPLATES = 30

/** Used until an admin saves the company's own (Settings → Email). */
export const DEFAULT_EMAIL_TEMPLATES: EmailTemplate[] = [
  {
    id: 'email-first-contact',
    name: 'First contact',
    subject: 'Your property enquiry with Svish Realty',
    body:
      'Dear {client},\n\nThank you for your enquiry. I’m {agent} from Svish Realty and I’ll be helping you with your property search.\n\nWhen would be a good time for a short call to understand what you’re looking for?\n\nKind regards,\n{agent}\nSvish Realty',
  },
  {
    id: 'email-property',
    name: 'Property details',
    subject: '{property}: details for you',
    body:
      'Dear {client},\n\nAs promised, here are the details of a property that matches what you’re looking for:\n\n{property}\n{details}\nPrice: {price}\n\nWould you like to arrange a viewing? Just reply to this email with a day and time that suit you.\n\nKind regards,\n{agent}\nSvish Realty',
  },
  {
    id: 'email-viewing',
    name: 'Viewing confirmation',
    subject: 'Viewing confirmed: {property}, {date}',
    body:
      'Dear {client},\n\nThis is to confirm your viewing of {property} on {date}.\n\nLocation: {location}\n\nIf anything changes, simply reply to this email or call me.\n\nKind regards,\n{agent}\nSvish Realty',
  },
  {
    id: 'email-follow-up',
    name: 'Follow-up',
    subject: 'Following up on your property search',
    body:
      'Dear {client},\n\nI wanted to follow up on your property search. Has anything changed in what you’re looking for, or would you like me to send you some new options?\n\nKind regards,\n{agent}\nSvish Realty',
  },
]

/** A reasonable email address check (the mail server has the final say). */
export function validEmail(value: string) {
  return /^[^\s@<>(),;:"[\]]+@[^\s@<>(),;:"[\]]+\.[^\s@<>(),;:"[\]]{2,}$/.test(value.trim()) && value.length <= 254
}

/** One line, no control characters (stops header injection), trimmed to length. */
export function cleanSubject(value: string) {
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, MAX_SUBJECT_LENGTH)
}

/** The template's subject and body with the placeholders filled in. */
export function fillEmailTemplate(template: EmailTemplate, values: TemplateValues) {
  return { subject: cleanSubject(fillTemplate(template.subject, values)), body: fillTemplate(template.body, values) }
}

/** mailto: link with the subject and message prefilled (used when sending isn't set up). */
export function mailtoUrl(to: string, subject: string, body: string) {
  const params = [
    subject ? `subject=${encodeURIComponent(subject)}` : '',
    body ? `body=${encodeURIComponent(body.replace(/\r?\n/g, '\r\n'))}` : '',
  ].filter(Boolean)
  return `mailto:${encodeURIComponent(to.trim()).replace(/%40/g, '@')}${params.length ? `?${params.join('&')}` : ''}`
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** A simple HTML version of a plain-text email: escaped, paragraphs and line breaks kept. */
export function emailHtml(body: string) {
  const paragraphs = body
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => `<p style="margin:0 0 14px">${escapeHtml(part).replace(/\n/g, '<br>')}</p>`)
  return `<!DOCTYPE html><html><body style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1f1b1c">${paragraphs.join('')}</body></html>`
}

/** Checks and tidies templates an admin saves. Returns an error message or the cleaned list. */
export function cleanEmailTemplates(
  input: unknown,
): { ok: true; templates: EmailTemplate[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: 'The templates could not be read.' }
  if (input.length > MAX_EMAIL_TEMPLATES) return { ok: false, error: `Keep it to ${MAX_EMAIL_TEMPLATES} templates or fewer.` }
  const templates: EmailTemplate[] = []
  for (const [index, raw] of input.entries()) {
    const item = (raw ?? {}) as Record<string, unknown>
    const text = (value: unknown, max: number) =>
      typeof value === 'string' ? value.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max) : ''
    const name = text(item.name, 80).replace(/\n/g, ' ')
    const subject = cleanSubject(text(item.subject, MAX_SUBJECT_LENGTH))
    const body = text(item.body, 4000)
    if (!name || !subject || !body) return { ok: false, error: 'Every template needs a name, a subject and a message.' }
    templates.push({ id: `email-${index + 1}`, name, subject, body })
  }
  return { ok: true, templates }
}
