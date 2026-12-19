// Listing feed for Property Finder or Bayut. Each portal is given its own
// secret link (Settings → Portal listings); the token in the link decides which
// portal's listings are returned. The portal reads it every so often and adds,
// updates or removes listings to match. See src/lib/portal-feed.ts.

import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { portalFeeds } from '@/db/schema'
import { logError, logWarn } from '@/lib/log'
import { buildFeedXml, feedPhotoPath } from '@/lib/portal-feed'
import { feedForToken, loadFeedListings } from '@/lib/portal-listings'
import { rateLimit } from '@/lib/rate-limit'
import { publicOrigin } from '@/lib/public-origin'

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const feed = await feedForToken(token)
  if (!feed) {
    logWarn('portalFeed', 'Unknown or revoked feed link', { tokenPrefix: token.slice(0, 6) })
    return new Response('Not found.', { status: 404 })
  }
  const limit = rateLimit(`feed:${feed.id}`, 60, 60_000)
  if (!limit.ok) return new Response('Too many requests.', { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } })
  try {
    const origin = publicOrigin(request)
    const xml = buildFeedXml(await loadFeedListings(), feed.portal, (photoId) => `${origin}${feedPhotoPath(token, photoId)}`)
    await db.update(portalFeeds).set({ lastReadAt: new Date() }).where(eq(portalFeeds.id, feed.id))
    return new Response(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex',
      },
    })
  } catch (error) {
    logError('portalFeed', error, { feedId: feed.id })
    return new Response('The feed could not be built. Please retry.', { status: 500 })
  }
}
