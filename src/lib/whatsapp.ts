import 'server-only'

// Sends WhatsApp messages through the WhatsApp Business Platform (Cloud API)
// and checks that webhook calls really come from WhatsApp.
//
// Settings (server only; see .env.example):
//   WHATSAPP_TOKEN            access token of a system user with whatsapp_business_messaging (secret)
//   WHATSAPP_PHONE_NUMBER_ID  the business number's id from the WhatsApp Manager
//   WHATSAPP_APP_SECRET       the Meta app's secret, used to check webhook signatures (secret)
//   WHATSAPP_VERIFY_TOKEN     any long random text, also entered in the Meta app's webhook settings (secret)
//   WHATSAPP_OPENING_TEMPLATE optional: approved template for clients who haven't written in 24 hours
//   WHATSAPP_TEMPLATE_LANGUAGE optional, default "en"
//   WHATSAPP_API_VERSION      optional Graph API version, default v23.0
// Without the first four, WhatsApp sending is off and the composer only opens WhatsApp.

import { createHmac, timingSafeEqual } from 'crypto'
import { recordServiceError, recordServiceOk } from '@/lib/service-status'

export function whatsappConfigured() {
  return Boolean(
    process.env.WHATSAPP_TOKEN &&
      process.env.WHATSAPP_PHONE_NUMBER_ID &&
      process.env.WHATSAPP_APP_SECRET &&
      process.env.WHATSAPP_VERIFY_TOKEN,
  )
}

export const openingTemplate = () => process.env.WHATSAPP_OPENING_TEMPLATE?.trim() || null
export const phoneNumberId = () => process.env.WHATSAPP_PHONE_NUMBER_ID ?? ''

/** Constant-time text comparison. */
export function sameSecret(a: string, b: string) {
  const left = Buffer.from(a, 'utf8')
  const right = Buffer.from(b, 'utf8')
  return left.length === right.length && timingSafeEqual(left, right)
}

/** Checks the X-Hub-Signature-256 header ("sha256=<hex>") against the raw body. */
export function validSignature(rawBody: string, header: string | null, appSecret: string) {
  if (!header?.startsWith('sha256=') || !appSecret) return false
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex')
  const given = header.slice(7).trim().toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(given)) return false
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(given, 'hex'))
}

type Fetch = typeof fetch
let testFetch: Fetch | null = null
/** Tests replace the call to WhatsApp with their own function (null restores it). */
export function setWhatsAppFetchForTests(fn: Fetch | null) {
  testFetch = fn
}

export type SendResult = { ok: true; messageId: string } | { ok: false; error: string; code?: number }

/** Plain-language reasons for the errors people actually hit. */
function explain(code: number | undefined, message: string) {
  switch (code) {
    case 131047:
      return 'This client hasn’t written in the last 24 hours, so WhatsApp only allows an approved template.'
    case 131026:
    case 131030:
      return 'This number can’t receive WhatsApp messages. Check the number or call the client.'
    case 131056:
      return 'Too many messages to this client in a short time. Wait a minute and try again.'
    case 132001:
      return 'The opening template isn’t approved in WhatsApp Manager (check its name and language).'
    case 190:
      return 'The WhatsApp access token has expired. An administrator needs to renew WHATSAPP_TOKEN.'
    default:
      return message ? `WhatsApp refused the message: ${message.slice(0, 160)}` : 'WhatsApp refused the message.'
  }
}

async function post(payload: Record<string, unknown>): Promise<SendResult> {
  const version = process.env.WHATSAPP_API_VERSION?.trim() || 'v23.0'
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId())}/messages`
  const response = await (testFetch ?? fetch)(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...payload }),
    signal: AbortSignal.timeout(15_000),
  })
  const body = (await response.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>
    error?: { code?: number; message?: string; error_data?: { details?: string } }
  }
  const messageId = body.messages?.[0]?.id
  if (response.ok && messageId) {
    void recordServiceOk('whatsapp-send')
    return { ok: true, messageId }
  }
  const code = body.error?.code
  const error = explain(code, body.error?.error_data?.details || body.error?.message || '')
  // Problems with the set-up (token, template, Meta's side), not with one client's number.
  if (code === 190 || code === 132001 || response.status === 401 || response.status >= 500) {
    void recordServiceError('whatsapp-send', error)
  }
  return { ok: false, code, error }
}

/** Free text (allowed within 24 hours of the client's last message). */
export const sendText = (to: string, text: string) =>
  post({ to, type: 'text', text: { preview_url: false, body: text } })

/**
 * The approved opening template, with {{1}} = client's first name and
 * {{2}} = the agent's name.
 */
export const sendOpeningTemplate = (to: string, clientFirstName: string, agentName: string) =>
  post({
    to,
    type: 'template',
    template: {
      name: openingTemplate(),
      language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || 'en' },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: clientFirstName || 'there' },
            { type: 'text', text: agentName },
          ],
        },
      ],
    },
  })
