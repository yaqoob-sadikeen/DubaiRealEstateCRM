import 'server-only'

// Sends email from the CRM over SMTP: Google Workspace, Microsoft 365, SendGrid,
// Mailgun, Amazon SES and most other providers offer an SMTP address.
//
// Settings (server only; see .env.example):
//   SMTP_HOST      e.g. smtp.gmail.com, smtp.office365.com, smtp.sendgrid.net
//   SMTP_PORT      optional, default 587 (STARTTLS); 465 uses TLS from the start
//   SMTP_USER      the sign-in for the SMTP server
//   SMTP_PASSWORD  its password or app password (secret)
//   EMAIL_FROM     the address emails come from, e.g. crm@svishrealty.com (default SMTP_USER)
// Clients see the agent's name as the sender and their replies go to the agent's
// own inbox (Reply-To). Without SMTP_HOST the composer opens the email app instead.

import { createTransport } from 'nodemailer'
import { emailHtml } from '@/lib/email-templates'
import { recordServiceError, recordServiceOk } from '@/lib/service-status'

export const EMAIL_SETTINGS = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD'] as const

const fromAddress = () => (process.env.EMAIL_FROM || process.env.SMTP_USER || '').trim()

export function emailConfigured() {
  return Boolean(process.env.SMTP_HOST && fromAddress())
}

/** Names of the settings still missing (never their values). */
export function missingEmailSettings() {
  const missing: string[] = EMAIL_SETTINGS.filter((name) => !process.env[name])
  if (!fromAddress()) missing.push('EMAIL_FROM')
  return missing
}

/** The address emails are sent from (not a secret; shown to the admin). */
export const emailFrom = () => fromAddress().replace(/^.*<([^>]+)>.*$/, '$1')

export type OutgoingEmail = {
  to: string
  subject: string
  text: string
  /** Shown as the sender's name, e.g. the agent. */
  fromName: string
  /** Where replies go (the agent's own address). */
  replyTo?: string
}
export type EmailResult = { ok: true; messageId: string } | { ok: false; error: string }

type Sender = (message: OutgoingEmail) => Promise<EmailResult>
let testSender: Sender | null = null
/** Tests replace the SMTP server with their own function (null restores it). */
export function setEmailSenderForTests(fn: Sender | null) {
  testSender = fn
}

type Transport = ReturnType<typeof createTransport>
let transport: Transport | null = null
let transportKey = ''

function smtp(): Transport {
  const port = Number(process.env.SMTP_PORT) || 587
  const key = [process.env.SMTP_HOST, port, process.env.SMTP_USER].join('|')
  if (!transport || key !== transportKey) {
    transport = createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: port !== 465 && port !== 25,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD ?? '' } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    })
    transportKey = key
  }
  return transport
}

/** A display name that can't break out of the From header. */
const safeName = (name: string) => name.replace(/["\\\r\n<>]/g, '').trim().slice(0, 80)

/** Plain-language reasons for what usually goes wrong. */
function explain(error: unknown) {
  const code = (error as { code?: string; responseCode?: number })?.code ?? ''
  const responseCode = (error as { responseCode?: number })?.responseCode ?? 0
  if (code === 'EAUTH') return 'The email server refused the CRM’s sign-in. Ask your administrator to check the email settings.'
  if (code === 'EENVELOPE' || (responseCode >= 550 && responseCode < 560))
    return 'The email server refused this address. Check the client’s email.'
  if (code === 'ECONNECTION' || code === 'ETIMEDOUT' || code === 'ESOCKET' || code === 'EDNS')
    return 'The email server couldn’t be reached. Please try again in a few minutes.'
  return 'The email could not be sent. Please try again.'
}

export async function sendEmail(message: OutgoingEmail): Promise<EmailResult> {
  if (testSender) return testSender(message)
  if (!emailConfigured()) return { ok: false, error: 'Email sending isn’t set up yet.' }
  try {
    const name = safeName(message.fromName)
    const info = await smtp().sendMail({
      from: name ? { name: `${name} (Svish Realty)`, address: emailFrom() } : emailFrom(),
      to: message.to,
      replyTo: message.replyTo,
      subject: message.subject,
      text: message.text,
      html: emailHtml(message.text),
    })
    void recordServiceOk('email')
    return { ok: true, messageId: String(info.messageId ?? '') }
  } catch (error) {
    const problem = explain(error)
    // A wrong client address is not a problem with the email set-up.
    if (!problem.includes('refused this address')) void recordServiceError('email', problem)
    return { ok: false, error: problem }
  }
}
