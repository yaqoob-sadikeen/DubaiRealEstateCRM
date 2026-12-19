import 'server-only'

// Loads what the portal feed needs and checks feed links. See portal-feed.ts
// for the XML and the rules on what is listed.

import { createHash, randomBytes } from 'crypto'
import { and, asc, eq, or } from 'drizzle-orm'
import { db } from '@/db'
import { portalFeeds, properties, propertyPhotos, users } from '@/db/schema'
import { TOKEN_PREFIX, looksLikeFeedToken, type FeedListing, type Portal } from '@/lib/portal-feed'

export const hashFeedToken = (token: string) => createHash('sha256').update(token, 'utf8').digest('hex')

export const newFeedToken = (portal: Portal) => `${TOKEN_PREFIX[portal]}${randomBytes(24).toString('base64url')}`

/** The active feed link for a token, or undefined. */
export async function feedForToken(token: string) {
  if (!looksLikeFeedToken(token)) return undefined
  const [feed] = await db
    .select()
    .from(portalFeeds)
    .where(and(eq(portalFeeds.tokenHash, hashFeedToken(token)), eq(portalFeeds.active, true)))
    .limit(1)
  return feed
}

/**
 * Properties ticked for any portal, with photos and the listing agent (whoever
 * added the property while their account is active, else the first active admin
 * as the brokerage contact).
 */
export async function loadFeedListings(): Promise<FeedListing[]> {
  const rows = await db
    .select({ property: properties, agent: { id: users.id, name: users.name, email: users.email, active: users.active } })
    .from(properties)
    .leftJoin(users, eq(properties.createdById, users.id))
    .where(or(eq(properties.publishPropertyFinder, true), eq(properties.publishBayut, true)))
    .orderBy(asc(properties.createdAt))
  if (rows.length === 0) return []
  const photoRows = await db
    .select({ id: propertyPhotos.id, propertyId: propertyPhotos.propertyId })
    .from(propertyPhotos)
    .orderBy(asc(propertyPhotos.sortOrder), asc(propertyPhotos.createdAt))
  const photos = new Map<string, string[]>()
  for (const photo of photoRows) photos.set(photo.propertyId, [...(photos.get(photo.propertyId) ?? []), photo.id])
  const [contact] = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.active, true)))
    .orderBy(asc(users.createdAt))
    .limit(1)
  return rows.map(({ property, agent }) => ({
    ...property,
    photoIds: photos.get(property.id) ?? [],
    agent: agent?.active ? { id: agent.id, name: agent.name, email: agent.email } : (contact ?? null),
  }))
}

/** Whether a photo belongs to a property that is listed on this portal right now. */
export async function photoListedOn(photoId: string, portal: Portal) {
  const [row] = await db
    .select({ photo: propertyPhotos, property: properties })
    .from(propertyPhotos)
    .innerJoin(properties, eq(propertyPhotos.propertyId, properties.id))
    .where(eq(propertyPhotos.id, photoId))
    .limit(1)
  if (!row) return undefined
  const { property } = row
  const ticked = portal === 'property-finder' ? property.publishPropertyFinder : property.publishBayut
  return ticked && property.status === 'available' && property.permitNumber?.trim() ? row.photo : undefined
}
