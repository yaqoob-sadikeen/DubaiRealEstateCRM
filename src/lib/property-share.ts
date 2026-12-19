// Sharing a property from the phone's share menu (WhatsApp, email, ...) or by
// copying the text on a computer. Pure wording here so it can be unit-tested;
// the photos are sent as files from the device, so no CRM link becomes public.

import { PROPERTY_MARKET_LABELS, PROPERTY_TYPE_LABELS, type PropertyItem } from './crm-types'

/** Photos attached to one share (WhatsApp and email handle a handful well). */
export const MAX_SHARED_PHOTOS = 5
/** Characters of the description included in the message. */
export const SHARE_DESCRIPTION_LIMIT = 280

const aed = (value: number) => `AED ${Math.round(value).toLocaleString('en-US')}`

/** Cuts text at a word boundary and adds "…" when it is too long. */
export function shorten(text: string, limit: number) {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= limit) return clean
  const cut = clean.slice(0, limit + 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > limit * 0.6 ? cut.slice(0, space) : clean.slice(0, limit)).replace(/[\s,.;:–-]+$/, '')}…`
}

/**
 * The message that goes with the photos:
 *
 *   Marina Vista · Tower 2
 *   AED 2,480,000
 *   2 bedrooms · 1,148 sq ft · Apartment
 *   Dubai Marina
 *   Off-plan · Handover Q4 2027 · Payment plan 80/20
 *
 *   Short description…
 *
 *   Permit no. 123456
 *   Sara, Svish Realty
 */
export function propertyShareText(property: PropertyItem, agentName?: string) {
  const beds =
    property.bedrooms === 0 ? 'Studio' : `${property.bedrooms} bedroom${property.bedrooms === 1 ? '' : 's'}`
  const facts = [
    beds,
    property.bathrooms ? `${property.bathrooms} bath${property.bathrooms === 1 ? '' : 's'}` : '',
    property.sizeSqft ? `${property.sizeSqft.toLocaleString('en-US')} sq ft` : '',
    PROPERTY_TYPE_LABELS[property.propertyType],
  ].filter(Boolean)
  const place = [property.project && !property.title.includes(property.project) ? property.project : '', property.area]
    .filter(Boolean)
    .join(', ')
  const market = [
    PROPERTY_MARKET_LABELS[property.market],
    property.handover ? `Handover ${property.handover}` : '',
    property.paymentPlan ? `Payment plan ${property.paymentPlan}` : '',
  ].filter(Boolean)
  const lines = [property.title, aed(property.priceAED), facts.join(' · '), place, market.join(' · ')]
  const description = property.description ? shorten(property.description, SHARE_DESCRIPTION_LIMIT) : ''
  const footer = [
    // Dubai rules: property adverts show their DLD / Trakheesi permit number.
    property.permitNumber ? `Permit no. ${property.permitNumber}` : '',
    agentName ? `${agentName}, Svish Realty` : 'Svish Realty',
  ].filter(Boolean)
  return [lines.filter(Boolean).join('\n'), description, footer.join('\n')].filter(Boolean).join('\n\n')
}

/** "marina-vista-tower-2-1.jpg" */
export function sharedPhotoName(property: Pick<PropertyItem, 'title'>, index: number, mimeType: string) {
  const slug =
    property.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'property'
  const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg'
  return `${slug}-${index + 1}.${extension}`
}

/** What goes on the lead's timeline when a property is shared with them. */
export const shareActivityText = (property: Pick<PropertyItem, 'title' | 'priceAED'>) =>
  `Shared ${property.title} (${aed(property.priceAED)})`
