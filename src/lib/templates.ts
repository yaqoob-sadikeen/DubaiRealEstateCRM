// WhatsApp message templates: defaults, placeholder filling and wa.me links.

import type { TemplateItem } from '@/lib/crm-types'

export const PLACEHOLDERS: Array<[string, string]> = [
  ['{client}', 'Client’s first name'],
  ['{agent}', 'Your name'],
  ['{property}', 'Property or project'],
  ['{details}', 'Property details (beds, size)'],
  ['{price}', 'Property price'],
  ['{date}', 'Viewing date and time'],
  ['{location}', 'Viewing location'],
]

/** Used until an admin saves the company's own templates. */
export const DEFAULT_TEMPLATES: TemplateItem[] = [
  {
    id: 'default-greeting',
    name: 'First contact',
    body: 'Hello {client}, this is {agent} from Svish Realty. Thank you for your enquiry! When is a good time to talk about your property search?',
  },
  {
    id: 'default-missed-call',
    name: 'Missed call',
    body: 'Hi {client}, I just tried calling you. Please let me know a convenient time to call back. – {agent}, Svish Realty',
  },
  {
    id: 'default-follow-up',
    name: 'Follow-up',
    body: 'Hi {client}, following up on your property search. Are you available for a quick call today? – {agent}',
  },
  {
    id: 'default-property',
    name: 'Property details',
    body: 'Hi {client}, here is a property that matches what you are looking for:\n{property} – {details}\nPrice: {price}\nWould you like to arrange a viewing? – {agent}, Svish Realty',
  },
  {
    id: 'default-viewing',
    name: 'Viewing confirmation',
    body: 'Hi {client}, confirming your viewing of {property} on {date}. Location: {location}. Looking forward to seeing you! – {agent}, Svish Realty',
  },
]

export type TemplateValues = Partial<Record<'client' | 'agent' | 'property' | 'details' | 'price' | 'date' | 'location', string>>

/** Replaces placeholders; unknown or empty ones are removed cleanly. */
export function fillTemplate(body: string, values: TemplateValues) {
  return body
    .replace(/\{(\w+)\}/g, (_, key: string) => (values as Record<string, string | undefined>)[key]?.trim() ?? '')
    .replace(/[ \t]+([,.!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

/** wa.me link with the message prefilled. */
export function whatsappUrl(phone: string, message: string) {
  const number = phone.replace(/\D/g, '').replace(/^00/, '')
  return `https://wa.me/${number}${message ? `?text=${encodeURIComponent(message)}` : ''}`
}
