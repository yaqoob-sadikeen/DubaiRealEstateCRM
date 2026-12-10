import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { leads, protectedDocuments } from '@/db/schema'
import { documentScope } from '@/lib/access'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { logError, logWarn } from '@/lib/log'
import { LIMITS, rateLimit } from '@/lib/rate-limit'
import { readStoredFile } from '@/lib/storage'

/** Downloads a protected client document after checking the viewer may see it. Every open is audited. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentAppUser()
  if (!user) return new Response('Please sign in.', { status: 401 })

  const { max, windowMs } = LIMITS.downloadsPerUser
  const limit = rateLimit(`downloads:${user.id}`, max, windowMs)
  if (!limit.ok) {
    logWarn('documents', 'Too many downloads', { userId: user.id })
    return new Response('Too many downloads. Please wait a minute.', {
      status: 429,
      headers: { 'Retry-After': String(limit.retryAfterSec) },
    })
  }

  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Not found.', { status: 404 })
  const [doc] = await db
    .select({
      storageKey: protectedDocuments.storageKey,
      mimeType: protectedDocuments.mimeType,
      fileName: protectedDocuments.fileName,
      documentType: protectedDocuments.documentType,
      teamId: protectedDocuments.teamId,
      leadName: leads.name,
    })
    .from(protectedDocuments)
    .leftJoin(leads, eq(protectedDocuments.leadId, leads.id))
    .where(and(eq(protectedDocuments.id, id), documentScope(user)))
    .limit(1)
  if (!doc) return new Response('Not found.', { status: 404 })

  let bytes: Buffer
  try {
    bytes = await readStoredFile(doc.storageKey)
  } catch (error) {
    logError('documents.read', error, { documentId: id })
    return new Response('The file is missing from storage.', { status: 404 })
  }
  await audit({
    actor: user,
    action: 'document.download',
    entityType: 'document',
    entityId: id,
    teamId: doc.teamId,
    summary: `Opened ${doc.documentType} document${doc.leadName ? ` of ${doc.leadName}` : ''}`,
  })
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': doc.mimeType,
      'Content-Length': String(bytes.length),
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
