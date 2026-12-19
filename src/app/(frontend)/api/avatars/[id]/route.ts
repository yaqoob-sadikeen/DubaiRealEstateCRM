import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { users } from '@/db/schema'
import { getCurrentAppUser } from '@/lib/app-auth'
import { logError } from '@/lib/log'
import { rateLimit } from '@/lib/rate-limit'
import { readStoredFile } from '@/lib/storage'

/** Serves a staff profile picture to signed-in staff (colleagues see each other's pictures). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentAppUser()
  if (!user) return new Response('Please sign in.', { status: 401 })
  // Generous: lead lists show an agent picture on every row.
  const limit = rateLimit(`avatars:${user.id}`, 600, 60_000)
  if (!limit.ok) {
    return new Response('Too many requests.', { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } })
  }
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Not found.', { status: 404 })
  const [owner] = await db
    .select({ avatarType: users.avatarType })
    .from(users)
    .where(eq(users.avatarId, id))
    .limit(1)
  if (!owner?.avatarType) return new Response('Not found.', { status: 404 })
  try {
    const bytes = await readStoredFile(`avatars/${id}`)
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': owner.avatarType,
        'Content-Length': String(bytes.length),
        // Each upload gets a new id, so a picture never changes (not shared caches).
        'Cache-Control': 'private, max-age=604800, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    logError('avatars.read', error, { avatarId: id })
    return new Response('The picture is missing from storage.', { status: 404 })
  }
}
