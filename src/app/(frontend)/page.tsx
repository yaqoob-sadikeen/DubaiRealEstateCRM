import CRMApp from '@/components/CRMApp'
import { getCurrentAppUser } from '@/lib/app-auth'
import { loadCRMData, serializeSession } from '@/lib/crm-data'

export default async function HomePage() {
  const user = await getCurrentAppUser()
  const data = user ? await loadCRMData(user) : null
  // One-click role logins load mock data in the browser only. They are on for
  // local development and hidden in production builds unless explicitly enabled.
  const demoLoginEnabled =
    process.env.NODE_ENV !== 'production' || process.env.ENABLE_DEMO_LOGIN === 'true'
  // Show the Google button only when both the browser and server settings exist.
  const googleSignInEnabled = Boolean(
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
      demoLoginEnabled={demoLoginEnabled}
      googleSignInEnabled={googleSignInEnabled}
    />
  )
}
