// WhatsApp Business Platform (Cloud API): numbers, the 24-hour reply window and
// reading the webhook that WhatsApp calls with replies and delivery updates.
// Pure logic shared by the server and the screens, so it can be unit-tested.

export type WhatsAppStatus = 'sent' | 'delivered' | 'read' | 'failed' | 'received'

/** A message in the conversation shown on a lead. */
export type WhatsAppMessageItem = {
  id: string
  direction: 'in' | 'out'
  body: string
  status: WhatsAppStatus
  error: string
  at: string
  author: string
}

/** What the composer needs to know before sending from the CRM. */
export type WhatsAppThread = {
  /** The company's WhatsApp Business number is connected. */
  enabled: boolean
  /** The client wrote in the last 24 hours, so any text may be sent. */
  windowOpen: boolean
  /** Name of the approved opening template used outside the 24 hours, if set up. */
  openingTemplate: string | null
  messages: WhatsAppMessageItem[]
}

/** WhatsApp lets a business send free text only within 24 hours of the client's last message. */
export const SERVICE_WINDOW_HOURS = 24

export function windowOpen(lastIncoming: Date | string | null | undefined, now: Date = new Date()) {
  if (!lastIncoming) return false
  const at = new Date(lastIncoming).getTime()
  return !Number.isNaN(at) && now.getTime() - at < SERVICE_WINDOW_HOURS * 60 * 60 * 1000
}

/**
 * Number in the international form WhatsApp expects (digits only, with the
 * country code). UAE numbers written locally ("050 123 4567", "50 123 4567")
 * get 971 in front. Null when it cannot be a phone number.
 */
export function toWhatsAppNumber(phone: string | null | undefined): string | null {
  let digits = (phone ?? '').replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (/^05\d{8}$/.test(digits)) digits = `971${digits.slice(1)}`
  else if (/^5\d{8}$/.test(digits)) digits = `971${digits}`
  return digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0') ? digits : null
}

/** Delivery states only move forward (a late "delivered" never replaces "read"). */
const RANK: Record<WhatsAppStatus, number> = { sent: 1, delivered: 2, read: 3, failed: 4, received: 0 }
export const statusMovesForward = (current: WhatsAppStatus, next: WhatsAppStatus) => RANK[next] > RANK[current]

export const STATUS_LABELS: Record<WhatsAppStatus, string> = {
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
  failed: 'Not delivered',
  received: 'Received',
}

// --- Webhook -----------------------------------------------------------------

export type IncomingMessage = {
  /** WhatsApp's message id (wamid...). */
  id: string
  from: string
  at: Date
  text: string
  /** The name the client set in WhatsApp. */
  profileName: string
}

export type StatusUpdate = {
  id: string
  status: Exclude<WhatsAppStatus, 'received'>
  at: Date
  error: string
}

type Json = Record<string, unknown>
const obj = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {})
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const str = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '')
const when = (seconds: unknown) => {
  const value = Number(str(seconds))
  return Number.isFinite(value) && value > 0 ? new Date(value * 1000) : new Date()
}

export const MAX_MESSAGE_LENGTH = 4096

/** Readable text for any kind of message (media is not downloaded, only described). */
export function messageText(message: Json): string {
  const type = str(message.type)
  const caption = (key: string) => str(obj(message[key]).caption)
  const withCaption = (label: string, key: string) => (caption(key) ? `${label} ${caption(key)}` : label)
  switch (type) {
    case 'text':
      return str(obj(message.text).body)
    case 'button':
      return str(obj(message.button).text)
    case 'interactive': {
      const reply = obj(message.interactive)
      return str(obj(reply.button_reply).title) || str(obj(reply.list_reply).title) || '[Reply]'
    }
    case 'image':
      return withCaption('[Photo]', 'image')
    case 'video':
      return withCaption('[Video]', 'video')
    case 'audio':
      return '[Voice message]'
    case 'document':
      return `[Document${str(obj(message.document).filename) ? `: ${str(obj(message.document).filename)}` : ''}]`
    case 'location':
      return '[Location]'
    case 'sticker':
      return '[Sticker]'
    case 'contacts':
      return '[Contact card]'
    case 'reaction':
      return `Reacted ${str(obj(message.reaction).emoji)}`.trim()
    default:
      return `[${type || 'Message'}]`
  }
}

/**
 * Replies and delivery updates in a webhook call. Only changes for our own
 * business number are read when `phoneNumberId` is given.
 */
export function parseWebhook(body: unknown, phoneNumberId?: string) {
  const messages: IncomingMessage[] = []
  const statuses: StatusUpdate[] = []
  for (const entry of list(obj(body).entry)) {
    for (const change of list(obj(entry).changes)) {
      const value = obj(obj(change).value)
      if (phoneNumberId && str(obj(value.metadata).phone_number_id) !== phoneNumberId) continue
      const names = new Map<string, string>()
      for (const contact of list(value.contacts)) {
        names.set(str(obj(contact).wa_id), str(obj(obj(contact).profile).name))
      }
      for (const raw of list(value.messages)) {
        const message = obj(raw)
        const id = str(message.id)
        const from = str(message.from).replace(/\D/g, '')
        if (!id || !from) continue
        messages.push({
          id,
          from,
          at: when(message.timestamp),
          text: messageText(message).slice(0, MAX_MESSAGE_LENGTH),
          profileName: (names.get(from) ?? '').slice(0, 120),
        })
      }
      for (const raw of list(value.statuses)) {
        const status = obj(raw)
        const kind = str(status.status)
        if (!str(status.id) || !['sent', 'delivered', 'read', 'failed'].includes(kind)) continue
        const error = obj(list(status.errors)[0])
        statuses.push({
          id: str(status.id),
          status: kind as StatusUpdate['status'],
          at: when(status.timestamp),
          error: (str(error.title) || str(error.message)).slice(0, 200),
        })
      }
    }
  }
  return { messages, statuses }
}
