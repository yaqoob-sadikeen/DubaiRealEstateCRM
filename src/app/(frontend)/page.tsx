import CRMApp from '@/components/CRMApp'
import { getSessionState } from '@/lib/app-auth'
import { loadCRMData, serializeSession } from '@/lib/crm-data'

// Always render per request: the page depends on the signed-in user.
export const dynamic = 'force-dynamic'

export default async function HomePage() {
  const state = await getSessionState()
  // Admins who haven't given their two-step code yet get the code screen, and no data.
  const user = state?.mfa === 'ok' ? state.user : null
  const initialMfa = state && state.mfa !== 'ok' ? { step: state.mfa, name: state.user.name } : null
  const data = user ? await loadCRMData(user) : null
  // One-click role logins load sample data in the browser only. They are on for
  // local development and hidden in production builds unless explicitly enabled.
  const demoLoginEnabled =
    process.env.NODE_ENV !== 'production' || process.env.ENABLE_DEMO_LOGIN === 'true'
  // Sign-in needs both the browser and the server Firebase settings.
  const firebaseEnabled = Boolean(
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN &&
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
      process.env.NEXT_PUBLIC_FIREBASE_APP_ID &&
      process.env.FIREBASE_CLIENT_EMAIL &&
      process.env.FIREBASE_PRIVATE_KEY,
  )
  return (
    <CRMApp
      initialSession={user ? serializeSession(user) : null}
      initialData={data}
      initialMfa={initialMfa}
      demoLoginEnabled={demoLoginEnabled}
      firebaseEnabled={firebaseEnabled}
    />
  )
}
