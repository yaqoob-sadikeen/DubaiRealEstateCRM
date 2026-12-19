import 'server-only'

import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth'

/** Cookie holding the Firebase session after sign-in. */
export const FIREBASE_SESSION_COOKIE = 'fb-session'
/** Matches the 8-hour app session. */
export const FIREBASE_SESSION_MS = 8 * 60 * 60 * 1000

const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL
// Stored on one line in env files; restore the real line breaks.
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n')

export const isFirebaseServerConfigured = () => Boolean(projectId && clientEmail && privateKey)

/** Firebase Admin auth, initialised once per server process. */
export function firebaseAdminAuth() {
  if (!isFirebaseServerConfigured()) {
    throw new Error('Firebase server credentials are not configured.')
  }
  const app = getApps().length
    ? getApp()
    : initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) })
  return getAuth(app)
}

// --- Fast session checks ------------------------------------------------------
//
// Verifying the session cookie's signature is local and instant. Checking
// whether it was revoked (sign-out, disabled account) needs a call to Firebase,
// which costs ~1 s, so that answer is remembered per person for a few minutes.
// Signing out records the revocation here immediately.

const REVOCATION_TTL_MS = 5 * 60 * 1000
type RevocationState = { checkedAt: number; validAfterSec: number; disabled: boolean }
// Kept on globalThis so API routes and pages (bundled separately by Next.js)
// share one record within the server process. With several server instances,
// a sign-out reaches the others within REVOCATION_TTL_MS.
const globalForAuth = globalThis as unknown as { svishRevocation?: Map<string, RevocationState> }
const revocation = (globalForAuth.svishRevocation ??= new Map<string, RevocationState>())

async function revocationState(uid: string) {
  const cached = revocation.get(uid)
  if (cached && Date.now() - cached.checkedAt < REVOCATION_TTL_MS) return cached
  const record = await firebaseAdminAuth().getUser(uid)
  const state = {
    checkedAt: Date.now(),
    validAfterSec: record.tokensValidAfterTime
      ? Math.floor(new Date(record.tokensValidAfterTime).getTime() / 1000)
      : 0,
    disabled: record.disabled,
  }
  revocation.set(uid, state)
  return state
}

/** Verifies a session cookie; throws if it is invalid, expired or revoked. */
export async function verifyAppSession(sessionCookie: string): Promise<DecodedIdToken> {
  const decoded = await firebaseAdminAuth().verifySessionCookie(sessionCookie, false)
  const state = await revocationState(decoded.uid)
  if (state.disabled || decoded.auth_time < state.validAfterSec) {
    throw new Error('Session revoked.')
  }
  return decoded
}

/** Ends every Firebase session for this person (the admin's "Sign out everywhere"). */
export async function revokeSessions(uid: string) {
  await firebaseAdminAuth().revokeRefreshTokens(uid)
  // Sessions issued before now are invalid; new sign-ins (later auth_time) are fine.
  revocation.set(uid, {
    checkedAt: Date.now(),
    validAfterSec: Math.floor(Date.now() / 1000),
    disabled: false,
  })
}
