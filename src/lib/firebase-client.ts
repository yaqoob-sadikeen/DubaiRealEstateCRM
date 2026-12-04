'use client'

import { getApp, getApps, initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth'

// Public web-app settings (safe in the browser by design).
const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
}

const firebaseAuth = () =>
  getAuth(getApps().length ? getApp() : initializeApp(firebaseConfig))

const messages: Record<string, string> = {
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site and try again.',
  'auth/unauthorized-domain':
    'This web address is not allowed to use Google sign-in. Open the app at http://localhost:3000 or add this domain in Firebase.',
  'auth/network-request-failed': 'Could not reach Google. Check your connection and try again.',
  'auth/operation-not-allowed': 'Google sign-in is turned off in Firebase.',
  'auth/account-exists-with-different-credential':
    'This email already signs in another way. Use that method instead.',
}

/**
 * Opens Google's account chooser and returns a Firebase ID token for the server
 * to verify. Returns null if the person closes the window.
 */
export async function signInWithGoogle(): Promise<string | null> {
  const auth = firebaseAuth()
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  try {
    const credential = await signInWithPopup(auth, provider)
    const idToken = await credential.user.getIdToken()
    // The server session cookie is the source of truth; don't keep a second
    // signed-in state in the browser.
    await signOut(auth)
    return idToken
  } catch (error) {
    const code = (error as { code?: string }).code ?? ''
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return null
    throw new Error(messages[code] ?? 'Google sign-in failed. Please try again.')
  }
}
