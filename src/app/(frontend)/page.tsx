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
  return (
    <CRMApp
      initialSession={user ? serializeSession(user) : null}
      initialData={data}
      demoLoginEnabled={demoLoginEnabled}
    />
  )
}
