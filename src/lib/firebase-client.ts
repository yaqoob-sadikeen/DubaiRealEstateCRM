'use client'

import { getApp, getApps, initializeApp } from 'firebase/app'
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth'

// Public web-app settings (safe in the browser by design).
const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
}

const firebaseAuth = () => getAuth(getApps().length ? getApp() : initializeApp(firebaseConfig))

const messages: Record<string, string> = {
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site and try again.',
  'auth/unauthorized-domain':
    'This web address is not allowed to sign in. Open the app at http://localhost:3000 or add this domain in Firebase.',
  'auth/network-request-failed': 'Could not reach the sign-in service. Check your connection and try again.',
  'auth/operation-not-allowed': 'This sign-in method is turned off in Firebase.',
  'auth/account-exists-with-different-credential':
    'This email already signs in another way. Use that method instead.',
  'auth/invalid-credential': 'Email or password is incorrect.',
  'auth/invalid-login-credentials': 'Email or password is incorrect.',
  'auth/wrong-password': 'Email or password is incorrect.',
  'auth/user-not-found': 'Email or password is incorrect.',
  'auth/user-disabled': 'This account has been disabled. Contact an administrator.',
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/missing-password': 'Enter your password.',
  'auth/email-already-in-use': 'An account with this email already exists. Sign in instead.',
  'auth/weak-password': 'Choose a stronger password (at least 8 characters).',
  'auth/password-does-not-meet-requirements':
    'Choose a stronger password (at least 8 characters with letters and numbers).',
  'auth/too-many-requests': 'Too many attempts. Please wait a few minutes and try again.',
}

const friendly = (error: unknown, fallback: string) => {
  const code = (error as { code?: string }).code ?? ''
  return new Error(messages[code] ?? fallback)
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
    throw friendly(error, 'Google sign-in failed. Please try again.')
  }
}

export type EmailSignInResult = { idToken: string } | { unverified: true }

/**
 * Signs in with email and password. Accounts whose email isn't verified yet get
 * a fresh verification email instead of a token.
 */
export async function signInWithEmail(email: string, password: string): Promise<EmailSignInResult> {
  const auth = firebaseAuth()
  try {
    const { user } = await signInWithEmailAndPassword(auth, email.trim(), password)
    if (!user.emailVerified) {
      await sendEmailVerification(user).catch(() => undefined)
      await signOut(auth)
      return { unverified: true }
    }
    const idToken = await user.getIdToken()
    await signOut(auth)
    return { idToken }
  } catch (error) {
    throw friendly(error, 'Sign-in failed. Please try again.')
  }
}

/** Creates an email/password account and sends the verification email. */
export async function signUpWithEmail(name: string, email: string, password: string) {
  const auth = firebaseAuth()
  try {
    const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password)
    await updateProfile(user, { displayName: name.trim() })
    await sendEmailVerification(user)
    await signOut(auth)
  } catch (error) {
    throw friendly(error, 'The account could not be created. Please try again.')
  }
}

/** Sends a password-reset email. Succeeds quietly for unknown emails (no account probing). */
export async function sendPasswordReset(email: string) {
  try {
    await sendPasswordResetEmail(firebaseAuth(), email.trim())
  } catch (error) {
    const code = (error as { code?: string }).code ?? ''
    if (code === 'auth/user-not-found') return
    throw friendly(error, 'The reset email could not be sent. Please try again.')
  }
}
