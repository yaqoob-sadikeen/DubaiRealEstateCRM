// WhatsApp webhook: the WhatsApp Business Platform calls this with client
// replies and delivery updates for messages sent from the CRM.
//
//   Callback URL: https://<your CRM address>/api/whatsapp/webhook
//   Verify token: the value of WHATSAPP_VERIFY_TOKEN
//   Subscribe to: messages
//
// GET answers Meta's one-time check when the webhook is set up. POST calls are
// signed with the app secret (X-Hub-Signature-256); unsigned calls are refused.

import { logError, logWarn } from '@/lib/log'
import { rateLimit } from '@/lib/rate-limit'
import { recordServiceError, recordServiceOk } from '@/lib/service-status'
import { phoneNumberId, sameSecret, validSignature, whatsappConfigured } from '@/lib/whatsapp'
import { parseWebhook } from '@/lib/whatsapp-format'
import { recordIncoming, recordStatuses } from '@/lib/whatsapp-inbox'

const MAX_BODY_BYTES = 1_000_000

export async function GET(request: Request) {
  if (!whatsappConfigured()) return new Response('Not found.', { status: 404 })
  const params = new URL(request.url).searchParams
  const token = params.get('hub.verify_token') ?? ''
  if (params.get('hub.mode') !== 'subscribe' || !sameSecret(token, process.env.WHATSAPP_VERIFY_TOKEN ?? '')) {
    logWarn('whatsapp.verify', 'Webhook check refused')
    return new Response('Forbidden.', { status: 403 })
  }
  return new Response(params.get('hub.challenge') ?? '', { headers: { 'Content-Type': 'text/plain' } })
}

export async function POST(request: Request) {
  if (!whatsappConfigured()) return new Response('Not found.', { status: 404 })
  const limit = rateLimit('whatsapp:webhook', 1200, 60_000)
  if (!limit.ok) return new Response('Too many requests.', { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } })
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return new Response('Request too large.', { status: 413 })
  }
  const raw = await request.text()
  if (raw.length > MAX_BODY_BYTES) return new Response('Request too large.', { status: 413 })
  if (!validSignature(raw, request.headers.get('x-hub-signature-256'), process.env.WHATSAPP_APP_SECRET ?? '')) {
    logWarn('whatsapp.webhook', 'Bad signature')
    void recordServiceError('whatsapp-webhook', 'A call with a wrong signature was refused (check WHATSAPP_APP_SECRET).')
    return new Response('Invalid signature.', { status: 401 })
  }
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return new Response('Invalid JSON.', { status: 400 })
  }
  try {
    const { messages, statuses } = parseWebhook(body, phoneNumberId())
    await recordIncoming(messages)
    await recordStatuses(statuses)
    void recordServiceOk('whatsapp-webhook')
  } catch (error) {
    // Answer 500 so WhatsApp retries later; repeats are ignored when they arrive.
    logError('whatsapp.webhook', error)
    void recordServiceError('whatsapp-webhook', 'A WhatsApp update arrived but could not be recorded (see the server log).')
    return new Response('Could not record the update.', { status: 500 })
  }
  return new Response('OK', { status: 200 })
}
