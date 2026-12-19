import 'server-only'

// Two-step sign-in for admins (they can see every client's documents and ID
// details). After the password or Google step, an admin enters a code from an
// authenticator app (src/lib/totp.ts) or a one-time recovery code. A signed
// cookie, tied to that browser's session, records that the code was given.
// Demo logins have no server session, so they never see this step.

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'
import type { DbUser } from '@/db/schema'

export const MFA_COOKIE = 'svish-mfa'
export type MfaState = 'ok' | 'setup' | 'verify'

const rawKey = () => process.env.MFA_SECRET_KEY ?? ''
/** The server has a key to protect authenticator secrets (MFA_SECRET_KEY, 32+ characters). */
export const mfaConfigured = () => rawKey().length >= 32
const derive = (purpose: string) => createHash('sha256').update(`${purpose}:${rawKey()}`).digest()
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

/** Who must give a code: admins. */
export const mfaRequired = (user: Pick<DbUser, 'role'>) => user.role === 'admin'

/** Encrypts an authenticator secret for the database (AES-256-GCM). */
export function sealSecret(secret: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', derive('mfa-secret'), iv)
  const body = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')}`
}

export function openSecret(sealed: string | null | undefined) {
  if (!sealed?.startsWith('v1.') || !mfaConfigured()) return null
  try {
    const raw = Buffer.from(sealed.slice(3), 'base64url')
    const decipher = createDecipheriv('aes-256-gcm', derive('mfa-secret'), raw.subarray(0, 12))
    decipher.setAuthTag(raw.subarray(12, 28))
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

const sign = (payload: string) => createHmac('sha256', derive('mfa-cookie')).update(payload).digest('base64url')

/** The cookie saying this browser session passed the code step (same lifetime as the session). */
export function mfaCookieFor(userId: string, sessionCookie: string, maxAgeSeconds: number) {
  const payload = Buffer.from(
    JSON.stringify({ u: userId, s: sha256(sessionCookie).slice(0, 32), e: Date.now() + maxAgeSeconds * 1000 }),
  ).toString('base64url')
  return `${payload}.${sign(payload)}`
}

export function mfaCookieValid(value: string | undefined, userId: string, sessionCookie: string) {
  if (!value || !mfaConfigured()) return false
  const [payload, signature] = value.split('.')
  if (!payload || !signature) return false
  const expected = Buffer.from(sign(payload))
  const given = Buffer.from(signature)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { u: string; s: string; e: number }
    return data.u === userId && data.s === sha256(sessionCookie).slice(0, 32) && data.e > Date.now()
  } catch {
    return false
  }
}

export function mfaStateFor(user: DbUser, sessionCookie: string, mfaCookie: string | undefined): MfaState {
  if (!mfaRequired(user)) return 'ok'
  if (user.mfaEnabledAt && mfaCookieValid(mfaCookie, user.id, sessionCookie)) return 'ok'
  return user.mfaEnabledAt ? 'verify' : 'setup'
}

// 32 characters (no l, o, 0 or 1), so each random byte maps evenly.
const RECOVERY_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'
const normalizeRecovery = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, '')
export const hashRecoveryCode = (code: string) => sha256(`recovery:${normalizeRecovery(code)}`)

/** Ten one-time recovery codes (shown once) and the hashes kept in the database. */
export function newRecoveryCodes() {
  const codes = Array.from({ length: 10 }, () => {
    const bytes = randomBytes(8)
    const chars = [...bytes].map((byte) => RECOVERY_ALPHABET[byte % RECOVERY_ALPHABET.length]).join('')
    return `${chars.slice(0, 4)}-${chars.slice(4)}`
  })
  return { codes, hashes: codes.map(hashRecoveryCode) }
}

export const looksLikeRecoveryCode = (code: string) => normalizeRecovery(code).length === 8
