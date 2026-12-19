// Two-step sign-in for admins (src/lib/mfa.ts). After the password or Google
// step the browser holds a session that loads nothing until a code is given:
//   setup-start    → a new authenticator secret (QR code and the key to type)
//   setup-confirm  → the first code; turns two-step on, returns recovery codes
//   verify         → a code from the app, or a recovery code
//   recovery-codes → (signed in fully) ten new recovery codes; the old ones stop working
// Codes never go into the audit log or the server logs.

import { and, eq, isNull, lt, or } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import QRCode from 'qrcode'
import { db } from '@/db'
import { users, type DbUser } from '@/db/schema'
import { getSessionState, sessionCookieOptions } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { loadCRMData, serializeSession } from '@/lib/crm-data'
import { logError, logWarn } from '@/lib/log'
import {
  hashRecoveryCode,
  looksLikeRecoveryCode,
  MFA_COOKIE,
  mfaConfigured,
  mfaCookieFor,
  newRecoveryCodes,
  openSecret,
  sealSecret,
} from '@/lib/mfa'
import { rateLimit, resetRateLimit } from '@/lib/rate-limit'
import { checkTotp, newTotpSecret, otpauthUrl } from '@/lib/totp'

const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status })
const WRONG = 'That code didn’t work. Check the time on your phone is set automatically, then try the newest code.'

/** Signs the browser in fully: the code cookie, and the CRM data for the screens. */
async function signedIn(user: DbUser, sessionCookie: string, extra: Record<string, unknown> = {}) {
  const data = await loadCRMData(user)
  const response = NextResponse.json({ ok: true, ...extra, data: { session: serializeSession(user), ...data } })
  response.cookies.set(MFA_COOKIE, mfaCookieFor(user.id, sessionCookie, sessionCookieOptions.maxAge), sessionCookieOptions)
  return response
}

export async function POST(request: Request) {
  const state = await getSessionState()
  if (!state) return fail('Your session has expired. Please sign in again.', 401)
  const { user, sessionCookie } = state
  if (!mfaConfigured()) {
    logWarn('mfa', 'MFA_SECRET_KEY is missing or too short', { userId: user.id })
    return fail('Two-step sign-in isn’t set up on this server yet (MFA_SECRET_KEY). Ask whoever runs the server.', 503)
  }
  let body: { action?: unknown; code?: unknown } = {}
  try {
    body = (await request.json()) as typeof body
  } catch {
    // Not JSON: handled below.
  }
  const action = typeof body.action === 'string' ? body.action : ''
  const code = typeof body.code === 'string' ? body.code.slice(0, 40) : ''
  const attemptKey = `mfa:${user.id}`

  try {
    if (action === 'setup-start') {
      if (state.mfa !== 'setup') return fail('Two-step sign-in is already set up.')
      const secret = newTotpSecret()
      await db.update(users).set({ mfaSecret: sealSecret(secret) }).where(and(eq(users.id, user.id), isNull(users.mfaEnabledAt)))
      const url = otpauthUrl(secret, user.email)
      const qr = await QRCode.toDataURL(url, { margin: 1, width: 220, errorCorrectionLevel: 'M' })
      return NextResponse.json({ ok: true, secret, qr })
    }

    if (action === 'setup-confirm' || action === 'verify') {
      const limit = rateLimit(attemptKey, 8, 10 * 60_000)
      if (!limit.ok) return fail(`Too many tries. Please wait ${Math.ceil(limit.retryAfterSec / 60)} minutes.`, 429)
      const [fresh] = await db.select().from(users).where(eq(users.id, user.id)).limit(1)
      if (!fresh) return fail('Your session has expired. Please sign in again.', 401)

      if (action === 'setup-confirm') {
        if (fresh.mfaEnabledAt) return fail('Two-step sign-in is already set up.')
        const secret = openSecret(fresh.mfaSecret)
        if (!secret) return fail('Start again: your setup key has expired.')
        const step = checkTotp(secret, code)
        if (step === null) return fail(WRONG)
        const recovery = newRecoveryCodes()
        await db
          .update(users)
          .set({ mfaEnabledAt: new Date(), mfaLastStep: step, mfaRecoveryCodes: recovery.hashes })
          .where(eq(users.id, user.id))
        resetRateLimit(attemptKey)
        await audit({ actor: user, action: 'auth.mfa_enabled', entityType: 'user', entityId: user.id, summary: `${user.name} turned on two-step sign-in` })
        return signedIn({ ...fresh, mfaEnabledAt: new Date() }, sessionCookie, { recoveryCodes: recovery.codes })
      }

      // verify
      if (!fresh.mfaEnabledAt) return fail('Set up two-step sign-in first.')
      const secret = openSecret(fresh.mfaSecret)
      if (!secret) {
        logError('mfa.verify', new Error('Authenticator secret could not be read (was MFA_SECRET_KEY changed?)'), { userId: user.id })
        return fail('Your two-step setup can’t be read on this server. Use a recovery code, or ask whoever runs the server to reset it.', 500)
      }
      const step = /^\d{6}$/.test(code.replace(/\s/g, '')) ? checkTotp(secret, code, Date.now(), fresh.mfaLastStep) : null
      if (step !== null) {
        // Each code works once, even if two tries arrive together.
        const [saved] = await db
          .update(users)
          .set({ mfaLastStep: step })
          .where(and(eq(users.id, user.id), or(isNull(users.mfaLastStep), lt(users.mfaLastStep, step))))
        if (saved.affectedRows === 1) {
          resetRateLimit(attemptKey)
          await audit({ actor: user, action: 'auth.mfa_verified', entityType: 'user', entityId: user.id, summary: `${user.name} gave their two-step code` })
          return signedIn(fresh, sessionCookie)
        }
      } else if (looksLikeRecoveryCode(code)) {
        const hash = hashRecoveryCode(code)
        const left = fresh.mfaRecoveryCodes ?? []
        if (left.includes(hash)) {
          await db.update(users).set({ mfaRecoveryCodes: left.filter((item) => item !== hash) }).where(eq(users.id, user.id))
          resetRateLimit(attemptKey)
          await audit({
            actor: user,
            action: 'auth.mfa_recovery',
            entityType: 'user',
            entityId: user.id,
            summary: `${user.name} signed in with a recovery code (${left.length - 1} left)`,
          })
          return signedIn(fresh, sessionCookie, { recoveryLeft: left.length - 1 })
        }
      }
      await audit({ actor: user, action: 'auth.mfa_failed', entityType: 'user', entityId: user.id, summary: `Wrong two-step code for ${user.name}` })
      return fail(WRONG)
    }

    if (action === 'recovery-codes') {
      if (state.mfa !== 'ok' || !user.mfaEnabledAt) return fail('Sign in with your code first.', 401)
      const recovery = newRecoveryCodes()
      await db.update(users).set({ mfaRecoveryCodes: recovery.hashes }).where(eq(users.id, user.id))
      await audit({ actor: user, action: 'auth.mfa_recovery_codes', entityType: 'user', entityId: user.id, summary: `${user.name} made new recovery codes` })
      return NextResponse.json({ ok: true, recoveryCodes: recovery.codes })
    }

    return fail('Unknown request.')
  } catch (error) {
    logError('mfa', error, { userId: user.id, action })
    return fail('Two-step sign-in is temporarily unavailable. Please try again.', 500)
  }
}
