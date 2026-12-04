import { NextResponse } from 'next/server'
import {
  APP_SESSION_COOKIE,
  appSessionCookieOptions,
  createPendingStaff,
  findStaffByEmail,
} from '@/lib/app-auth'
import { loadCRMData, serializeSession } from '@/lib/crm-data'
import {
  FIREBASE_SESSION_COOKIE,
  FIREBASE_SESSION_MS,
  firebaseAdminAuth,
  isFirebaseServerConfigured,
} from '@/lib/firebase-admin'

const fail = (error: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ ok: false, error, ...extra }, { status })

/** True when the Figma-hosted staff database isn't reachable (local `npm run dev`). */
const isBackendUnavailable = (error: unknown) =>
  error instanceof Error &&
  (error.name === 'FigmaEnvironmentError' || /Environment ID could not be resolved/.test(error.message))

/**
 * Exchanges a Google sign-in (a Firebase ID token from the browser) for an app
 * session, after matching the verified email to a staff account.
 */
export async function POST(request: Request) {
  if (!isFirebaseServerConfigured()) {
    return fail('Google sign-in is not configured on this server.', 503)
  }

  let idToken = ''
  try {
    const body = (await request.json()) as { idToken?: unknown }
    idToken = typeof body.idToken === 'string' ? body.idToken : ''
  } catch {
    // handled below
  }
  if (!idToken) return fail('Google sign-in failed. Please try again.', 400)

  const auth = firebaseAdminAuth()
  let decoded
  try {
    decoded = await auth.verifyIdToken(idToken, true)
  } catch {
    return fail('Google sign-in could not be verified. Please try again.', 401)
  }
  if (decoded.firebase.sign_in_provider !== 'google.com') {
    return fail('Please use the Google button to sign in with Google.', 400)
  }
  if (!decoded.email || !decoded.email_verified) {
    return fail('Your Google account email is not verified.', 401)
  }
  // Session cookies may only be created from a fresh sign-in.
  if (Date.now() / 1000 - decoded.auth_time > 5 * 60) {
    return fail('Please sign in with Google again.', 401)
  }

  const email = decoded.email.toLowerCase()
  const name = typeof decoded.name === 'string' ? decoded.name : email

  let user
  try {
    user = await findStaffByEmail(email)
  } catch (error) {
    // Local development only: the staff database lives in Figma Cloud, so let the
    // verified Google user into the sample-data demo instead of failing.
    if (process.env.NODE_ENV !== 'production' && isBackendUnavailable(error)) {
      return NextResponse.json({ ok: true, demo: true, profile: { name, email } })
    }
    return fail('Sign-in is temporarily unavailable. Please try again shortly.', 503)
  }

  if (!user) {
    try {
      await createPendingStaff(name, email)
    } catch {
      return fail('We could not create your account. Please contact an administrator.', 500)
    }
    return fail(
      'Thanks for signing up. Your account is waiting for an administrator to approve it.',
      403,
      { pending: true },
    )
  }
  if (user.active === false) {
    return fail('Your account is waiting for an administrator to approve it.', 403, {
      pending: true,
    })
  }

  let sessionCookie
  try {
    sessionCookie = await auth.createSessionCookie(idToken, { expiresIn: FIREBASE_SESSION_MS })
  } catch {
    return fail('Google sign-in could not be completed. Please try again.', 401)
  }

  const data = await loadCRMData(user)
  const response = NextResponse.json({ ok: true, data: { session: serializeSession(user), ...data } })
  response.cookies.set(FIREBASE_SESSION_COOKIE, sessionCookie, appSessionCookieOptions)
  response.cookies.delete(APP_SESSION_COOKIE)
  return response
}
