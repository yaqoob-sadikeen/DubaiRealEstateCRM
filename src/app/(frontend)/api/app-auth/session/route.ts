import { NextResponse } from 'next/server'
import { createPendingStaff, findStaffForIdentity, sessionCookieOptions } from '@/lib/app-auth'
import { loadCRMData, serializeSession } from '@/lib/crm-data'
import {
  FIREBASE_SESSION_COOKIE,
  FIREBASE_SESSION_MS,
  firebaseAdminAuth,
  isFirebaseServerConfigured,
} from '@/lib/firebase-admin'

const fail = (error: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ ok: false, error, ...extra }, { status })

const ALLOWED_PROVIDERS = new Set(['google.com', 'password'])
const PENDING_MESSAGE = 'Your account is waiting for an administrator to approve it.'

/**
 * Exchanges a Firebase sign-in (Google or email/password) for an app session.
 * The browser sends the Firebase ID token; the server verifies it, matches the
 * verified email to a staff account in MySQL and sets an httpOnly cookie.
 */
export async function POST(request: Request) {
  if (!isFirebaseServerConfigured()) {
    return fail('Sign-in is not configured on this server.', 503)
  }

  let idToken = ''
  try {
    const body = (await request.json()) as { idToken?: unknown }
    idToken = typeof body.idToken === 'string' ? body.idToken : ''
  } catch {
    // handled below
  }
  if (!idToken) return fail('Sign-in failed. Please try again.', 400)

  const auth = firebaseAdminAuth()
  let decoded
  try {
    decoded = await auth.verifyIdToken(idToken, true)
  } catch {
    return fail('Your sign-in could not be verified. Please try again.', 401)
  }
  if (!ALLOWED_PROVIDERS.has(decoded.firebase.sign_in_provider)) {
    return fail('This sign-in method is not supported.', 400)
  }
  if (!decoded.email || !decoded.email_verified) {
    return fail('Please verify your email address before signing in.', 401, { unverified: true })
  }
  // Session cookies may only be created from a fresh sign-in.
  if (Date.now() / 1000 - decoded.auth_time > 5 * 60) {
    return fail('Please sign in again.', 401)
  }

  const email = decoded.email.toLowerCase()
  const name = typeof decoded.name === 'string' && decoded.name.trim() ? decoded.name : email

  let lookup
  try {
    lookup = await findStaffForIdentity(decoded.uid, email)
  } catch {
    return fail('Sign-in is temporarily unavailable (database not reachable).', 503)
  }

  if (lookup.status === 'conflict') {
    return fail('This email is linked to a different sign-in. Contact an administrator.', 403)
  }
  if (lookup.status === 'none') {
    try {
      await createPendingStaff(decoded.uid, name, email)
    } catch {
      return fail('We could not create your account. Please contact an administrator.', 500)
    }
    return fail(`Thanks for signing up. ${PENDING_MESSAGE}`, 403, { pending: true })
  }
  const user = lookup.user
  if (!user.active) return fail(PENDING_MESSAGE, 403, { pending: true })

  let sessionCookie
  try {
    sessionCookie = await auth.createSessionCookie(idToken, { expiresIn: FIREBASE_SESSION_MS })
  } catch {
    return fail('Sign-in could not be completed. Please try again.', 401)
  }

  const data = await loadCRMData(user)
  const response = NextResponse.json({ ok: true, data: { session: serializeSession(user), ...data } })
  response.cookies.set(FIREBASE_SESSION_COOKIE, sessionCookie, sessionCookieOptions)
  return response
}
