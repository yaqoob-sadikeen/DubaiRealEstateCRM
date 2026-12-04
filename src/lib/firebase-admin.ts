import 'server-only'

import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'

/** Cookie holding the Firebase session after a Google sign-in. */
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
