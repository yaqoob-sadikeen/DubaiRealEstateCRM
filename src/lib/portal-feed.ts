// The listing feed that Property Finder and Bayut read to copy the brokerage's
// properties (so agents don't post them twice). Pure logic, unit-tested.
//
// Both portals import the same XML layout (the "Property Finder" format, which
// Bayut also accepts). Each portal gets its own secret link and sees only the
// properties ticked for it. The feed is a full snapshot: a property that is
// reserved, sold, taken off the market or unticked drops out, and the portal
// removes the listing at its next read (usually every 30 minutes to 2 hours).
//
// Dubai rules: a listing needs its DLD / Trakheesi advertising permit number,
// so properties without one are never sent.

import type { PropertyMarket, PropertyStatus, PropertyType } from './crm-types'

export type Portal = 'property-finder' | 'bayut'

export const PORTAL_LABELS: Record<Portal, string> = {
  'property-finder': 'Property Finder',
  bayut: 'Bayut & dubizzle',
}

export type FeedListing = {
  id: string
  title: string
  area: string
  project: string | null
  developer: string | null
  propertyType: PropertyType
  bedrooms: number
  bathrooms: number | null
  sizeSqft: number | null
  priceAED: number
  market: PropertyMarket
  status: PropertyStatus
  handover: string | null
  permitNumber: string | null
  description: string | null
  publishPropertyFinder: boolean
  publishBayut: boolean
  updatedAt: Date
  /** Photo ids in display order (cover first). */
  photoIds: string[]
  agent: { id: string; name: string; email: string } | null
}

/** Stable listing reference the portals use to recognise a property: "SR-4F2A9C01B7". */
export const listingReference = (id: string) => `SR-${id.replace(/-/g, '').slice(0, 10).toUpperCase()}`

/** Why a property is not on a portal, or null when it is listed there. */
export function portalBlocker(
  listing: Pick<FeedListing, 'status' | 'permitNumber' | 'publishPropertyFinder' | 'publishBayut'>,
  portal: Portal,
): string | null {
  const ticked = portal === 'property-finder' ? listing.publishPropertyFinder : listing.publishBayut
  if (!ticked) return 'Not ticked for this portal'
  if (!listing.permitNumber?.trim()) return 'Needs a permit number'
  if (listing.status !== 'available') return 'Only available properties are listed'
  return null
}

export const inFeed = (listing: FeedListing, portal: Portal) => portalBlocker(listing, portal) === null

/** Portal property-type codes. */
const TYPE_CODES: Record<PropertyType, string> = {
  apartment: 'AP',
  villa: 'VH',
  townhouse: 'TH',
  penthouse: 'PH',
  office: 'OF',
  retail: 'RE',
  plot: 'LP',
}
const COMMERCIAL: PropertyType[] = ['office', 'retail']

/** RS = residential sale, CS = commercial sale (the inventory holds properties for sale). */
export const offeringType = (type: PropertyType) => (COMMERCIAL.includes(type) ? 'CS' : 'RS')
export const propertyTypeCode = (type: PropertyType) => TYPE_CODES[type]

/** "2026-12-19 14:05:09" in Dubai time, the timestamp style the portals use. */
export function feedTime(date: Date) {
  const shifted = new Date(date.getTime() + 4 * 60 * 60 * 1000)
  return shifted.toISOString().slice(0, 19).replace('T', ' ')
}

/** Text in CDATA, safe even when it contains "]]>"; control characters are removed. */
export function cdata(value: string) {
  // eslint-disable-next-line no-control-regex -- strip characters XML does not allow
  const clean = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
  return `<![CDATA[${clean.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`
}

const attr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const tag = (name: string, value: string | number | null | undefined, indent = '    ') => {
  if (value === null || value === undefined || value === '') return ''
  return `${indent}<${name}>${typeof value === 'number' ? value : cdata(value)}</${name}>\n`
}

/**
 * The XML for one portal. `photoUrl` turns a photo id into an address the
 * portal can download (it copies the photos to its own servers).
 */
export function buildFeedXml(
  listings: FeedListing[],
  portal: Portal,
  photoUrl: (photoId: string) => string,
  now: Date = new Date(),
) {
  const shown = listings.filter((listing) => inFeed(listing, portal))
  const items = shown.map((listing) => {
    const updated = feedTime(listing.updatedAt)
    const photos = listing.photoIds
      .map((id) => `      <url last_update="${attr(updated)}">${cdata(photoUrl(id))}</url>\n`)
      .join('')
    const agent = listing.agent
      ? `    <agent>\n${tag('id', listing.agent.id, '      ')}${tag('name', listing.agent.name, '      ')}${tag(
          'email',
          listing.agent.email,
          '      ',
        )}    </agent>\n`
      : ''
    return (
      `  <property last_update="${attr(updated)}">\n` +
      tag('reference_number', listingReference(listing.id)) +
      tag('permit_number', listing.permitNumber?.trim()) +
      tag('offering_type', offeringType(listing.propertyType)) +
      tag('property_type', propertyTypeCode(listing.propertyType)) +
      tag('price', Math.round(listing.priceAED)) +
      tag('city', 'Dubai') +
      tag('community', listing.area) +
      tag('sub_community', listing.project) +
      tag('title_en', listing.title) +
      tag('description_en', listing.description || listing.title) +
      tag('size', listing.sizeSqft) +
      // 0 = studio.
      tag('bedroom', listing.bedrooms) +
      tag('bathroom', listing.bathrooms) +
      tag('developer', listing.developer) +
      tag('completion_status', listing.market === 'off-plan' ? 'off_plan' : 'completed') +
      tag('handover_date', listing.market === 'off-plan' ? listing.handover : null) +
      agent +
      (photos ? `    <photo>\n${photos}    </photo>\n` : '') +
      `  </property>\n`
    )
  })
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<list last_update="${attr(feedTime(now))}" listing_count="${shown.length}">\n` +
    items.join('') +
    `</list>\n`
  )
}

/** Feed tokens: "pf_..." for Property Finder, "by_..." for Bayut. */
export const TOKEN_PREFIX: Record<Portal, string> = { 'property-finder': 'pf_', bayut: 'by_' }

export const feedPath = (token: string) => `/api/portal-feed/${token}`
export const feedPhotoPath = (token: string, photoId: string) => `/api/portal-feed/${token}/photos/${photoId}`

/** A token's shape, checked before touching the database. */
export const looksLikeFeedToken = (value: string) => /^(pf|by)_[A-Za-z0-9_-]{32}$/.test(value)
