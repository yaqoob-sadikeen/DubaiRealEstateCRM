'use server'

// Server Actions for the Property Finder and Bayut listing feeds (admins only).

import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { portalFeeds, PORTALS } from '@/db/schema'
import { fail, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { logError } from '@/lib/log'
import { listingReference, PORTAL_LABELS, portalBlocker, type Portal } from '@/lib/portal-feed'
import { hashFeedToken, loadFeedListings, newFeedToken } from '@/lib/portal-listings'

export type PortalFeedStatus = {
  portal: Portal
  label: string
  /** The active link's first characters, or null when the portal has no link. */
  tokenPrefix: string | null
  createdAt: string | null
  lastReadAt: string | null
  listed: Array<{ id: string; title: string; reference: string }>
  /** Ticked for this portal but not sent, and why. */
  waiting: Array<{ id: string; title: string; reason: string }>
}

const isPortal = (value: unknown): value is Portal => typeof value === 'string' && (PORTALS as readonly string[]).includes(value)

async function adminUser() {
  const user = await getCurrentAppUser()
  if (!user) return { error: fail(SESSION_EXPIRED) }
  const limited = throttle(user)
  if (limited) return { error: limited }
  if (user.role !== 'admin') return { error: fail('Only administrators can manage portal listings.') }
  return { user }
}

/** Each portal's feed link and which properties it carries. */
export async function listPortalFeedsAction(): Promise<ActionResult<PortalFeedStatus[]>> {
  const { user, error } = await adminUser()
  if (!user) return error
  try {
    const [feeds, listings] = await Promise.all([
      db.select().from(portalFeeds).where(eq(portalFeeds.active, true)).orderBy(desc(portalFeeds.createdAt)),
      loadFeedListings(),
    ])
    return {
      ok: true,
      data: PORTALS.map((portal) => {
        const feed = feeds.find((item) => item.portal === portal)
        const listed: PortalFeedStatus['listed'] = []
        const waiting: PortalFeedStatus['waiting'] = []
        for (const listing of listings) {
          const reason = portalBlocker(listing, portal)
          if (!reason) listed.push({ id: listing.id, title: listing.title, reference: listingReference(listing.id) })
          else if (reason !== 'Not ticked for this portal') waiting.push({ id: listing.id, title: listing.title, reason })
        }
        return {
          portal,
          label: PORTAL_LABELS[portal],
          tokenPrefix: feed?.tokenPrefix ?? null,
          createdAt: feed?.createdAt.toISOString() ?? null,
          lastReadAt: feed?.lastReadAt?.toISOString() ?? null,
          listed,
          waiting,
        }
      }),
    }
  } catch (caught) {
    logError('listPortalFeedsAction', caught, { userId: user.id })
    return fail('Portal listings could not be loaded.')
  }
}

/**
 * Creates the portal's feed link (replacing any earlier one, which stops
 * working). The token is returned once; only its hash is stored.
 */
export async function createPortalFeedAction(portal: string): Promise<ActionResult<{ token: string }>> {
  const { user, error } = await adminUser()
  if (!user) return error
  if (!isPortal(portal)) return fail('Choose Property Finder or Bayut.')
  try {
    const token = newFeedToken(portal)
    await db.transaction(async (tx) => {
      await tx.update(portalFeeds).set({ active: false }).where(and(eq(portalFeeds.portal, portal), eq(portalFeeds.active, true)))
      await tx.insert(portalFeeds).values({
        portal,
        tokenHash: hashFeedToken(token),
        tokenPrefix: token.slice(0, 9),
        createdById: user.id,
      })
    })
    await audit({
      actor: user,
      action: 'settings.portal_feed',
      entityType: 'integration',
      summary: `Created a new ${PORTAL_LABELS[portal]} feed link`,
    })
    return { ok: true, data: { token } }
  } catch (caught) {
    logError('createPortalFeedAction', caught, { userId: user.id })
    return fail('The feed link could not be created.')
  }
}

/** Turns the portal's feed link off (the portal stops getting updates from the CRM). */
export async function revokePortalFeedAction(portal: string): Promise<ActionResult> {
  const { user, error } = await adminUser()
  if (!user) return error
  if (!isPortal(portal)) return fail('Choose Property Finder or Bayut.')
  try {
    await db.update(portalFeeds).set({ active: false }).where(and(eq(portalFeeds.portal, portal), eq(portalFeeds.active, true)))
    await audit({
      actor: user,
      action: 'settings.portal_feed',
      entityType: 'integration',
      summary: `Turned off the ${PORTAL_LABELS[portal]} feed link`,
    })
    return { ok: true, data: undefined }
  } catch (caught) {
    logError('revokePortalFeedAction', caught, { userId: user.id })
    return fail('The feed link could not be turned off.')
  }
}
