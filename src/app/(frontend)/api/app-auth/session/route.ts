import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { createPendingStaff, findStaffForIdentity, sessionCookieOptions } from '@/lib/app-auth'
import { audit, requestIp } from '@/lib/audit'
import { loadCRMData, serializeSession } from '@/lib/crm-data'
import {
  FIREBASE_SESSION_COOKIE,
  FIREBASE_SESSION_MS,
  firebaseAdminAuth,
  isFirebaseServerConfigured,
} from '@/lib/firebase-admin'
import { logError, logWarn } from '@/lib/log'
import { MFA_COOKIE, mfaRequired } from '@/lib/mfa'
import { LIMITS, rateLimit, resetRateLimit } from '@/lib/rate-limit'
import { deviceLabel } from '@/lib/notifications'
import { publicOrigin } from '@/lib/public-origin'
import { recordSession } from '@/lib/sessions'
import { alertNewSignIn, DEVICE_COOKIE, deviceCookieOptions, recogniseDevice } from '@/lib/sign-in-alerts'

const fail = (error: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ ok: false, error, ...extra }, { status })

const ALLOWED_PROVIDERS = new Set(['google.com', 'password'])
const PENDING_MESSAGE = 'Your account is waiting for an administrator to approve it.'

const tooMany = (retryAfterSec: number) =>
  NextResponse.json(
    { ok: false, error: `Too many sign-in attempts. Please wait ${Math.ceil(retryAfterSec / 60)} minutes and try again.` },
    { status: 429, headers: { 'Retry-After': String(retryAfterSec) } },
  )

/**
 * Exchanges a Firebase sign-in (Google or email/password) for an app session.
 * The browser sends the Firebase ID token; the server verifies it, matches the
 * verified email to a staff account in MySQL and sets an httpOnly cookie.
 */
export async function POST(request: Request) {
  if (!isFirebaseServerConfigured()) {
    return fail('Sign-in is not configured on this server.', 503)
  }

  const ip = (await requestIp()) ?? 'unknown'
  const ipLimit = rateLimit(`signin-ip:${ip}`, LIMITS.signInPerIp.max, LIMITS.signInPerIp.windowMs)
  if (!ipLimit.ok) {
    logWarn('signIn', 'Too many attempts from one address', { ip })
    return tooMany(ipLimit.retryAfterSec)
  }

  let idToken = ''
  try {
    const body = (await request.json()) as { idToken?: unknown }
    idToken = typeof body.idToken === 'string' ? body.idToken.slice(0, 5000) : ''
  } catch {
    // Not JSON: handled below.
  }
  if (!idToken) return fail('Sign-in failed. Please try again.', 400)

  const auth = firebaseAdminAuth()
  let decoded
  try {
    decoded = await auth.verifyIdToken(idToken, true)
  } catch (error) {
    logWarn('signIn', 'Rejected ID token', { ip, reason: error instanceof Error ? error.message.slice(0, 120) : 'unknown' })
    return fail('Your sign-in could not be verified. Please try again.', 401)
  }

  const accountKey = `signin-account:${decoded.uid}`
  const accountLimit = rateLimit(accountKey, LIMITS.signInPerAccount.max, LIMITS.signInPerAccount.windowMs)
  if (!accountLimit.ok) {
    logWarn('signIn', 'Too many attempts for one account', { uid: decoded.uid })
    return tooMany(accountLimit.retryAfterSec)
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
  } catch (error) {
    logError('signIn.lookup', error)
    return fail('Sign-in is temporarily unavailable (database not reachable).', 503)
  }

  if (lookup.status === 'conflict') {
    await audit({
      actor: { name: email },
      action: 'auth.denied',
      entityType: 'user',
      summary: `Sign-in refused for ${email}: email linked to a different account`,
    })
    return fail('This email is linked to a different sign-in. Contact an administrator.', 403)
  }
  if (lookup.status === 'none') {
    try {
      await createPendingStaff(decoded.uid, name, email)
    } catch (error) {
      logError('signIn.createPending', error)
      return fail('We could not create your account. Please contact an administrator.', 500)
    }
    await audit({
      actor: { name },
      action: 'auth.signup',
      entityType: 'user',
      summary: `New sign-up waiting for approval: ${name} (${email})`,
    })
    return fail(`Thanks for signing up. ${PENDING_MESSAGE}`, 403, { pending: true })
  }
  const user = lookup.user
  if (!user.active) {
    await audit({
      actor: user,
      action: 'auth.denied',
      entityType: 'user',
      entityId: user.id,
      summary: `Sign-in refused for ${user.name}: account not active`,
    })
    return fail(PENDING_MESSAGE, 403, { pending: true })
  }

  let sessionCookie
  try {
    sessionCookie = await auth.createSessionCookie(idToken, { expiresIn: FIREBASE_SESSION_MS })
  } catch (error) {
    logError('signIn.sessionCookie', error, { userId: user.id })
    return fail('Sign-in could not be completed. Please try again.', 401)
  }
  // The cookie only works while this device's row exists (src/lib/sessions.ts).
  const userAgent = request.headers.get('user-agent') ?? ''
  const clientIp = ip === 'unknown' ? null : ip
  let device: { token: string; isNew: boolean; deviceId: string }
  let sessionId: string
  try {
    device = await recogniseDevice(user.id, (await cookies()).get(DEVICE_COOKIE)?.value, userAgent)
    sessionId = await recordSession(user.id, sessionCookie, userAgent, clientIp, device)
  } catch (error) {
    logError('signIn.recordSession', error, { userId: user.id })
    return fail('Sign-in is temporarily unavailable (database not reachable).', 503)
  }
  if (device.isNew) {
    // Tell them on their other devices and by email, with a way to sign this one out.
    alertNewSignIn(user, { id: sessionId, device: deviceLabel(userAgent), at: new Date(), ip: clientIp }, publicOrigin(request))
    await audit({
      actor: user,
      action: 'auth.new_device',
      entityType: 'user',
      entityId: user.id,
      summary: `${user.name} signed in on a new device (${deviceLabel(userAgent)}); they were alerted`,
    })
  }

  resetRateLimit(accountKey)
  const needsCode = mfaRequired(user)
  await audit({
    actor: user,
    action: 'auth.sign_in',
    entityType: 'user',
    entityId: user.id,
    summary: `${user.name} signed in with ${decoded.firebase.sign_in_provider === 'google.com' ? 'Google' : 'email'}${needsCode ? ' (two-step code next)' : ''}`,
  })
  // Admins give a code from their authenticator app next (src/lib/mfa.ts):
  // nothing is loaded until they do.
  if (needsCode) {
    const response = NextResponse.json({ ok: true, mfa: user.mfaEnabledAt ? 'verify' : 'setup', name: user.name })
    response.cookies.set(FIREBASE_SESSION_COOKIE, sessionCookie, sessionCookieOptions)
    response.cookies.set(DEVICE_COOKIE, device.token, deviceCookieOptions)
    response.cookies.delete(MFA_COOKIE)
    return response
  }
  const data = await loadCRMData(user)
  const response = NextResponse.json({ ok: true, data: { session: serializeSession(user), ...data } })
  response.cookies.set(FIREBASE_SESSION_COOKIE, sessionCookie, sessionCookieOptions)
  response.cookies.set(DEVICE_COOKIE, device.token, deviceCookieOptions)
  return response
}
