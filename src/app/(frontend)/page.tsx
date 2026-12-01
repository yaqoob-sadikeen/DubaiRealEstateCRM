import CRMApp from '@/components/CRMApp'
import { getCurrentAppUser } from '@/lib/app-auth'
import { loadCRMData, serializeSession } from '@/lib/crm-data'

export default async function HomePage() {
  const user = await getCurrentAppUser()
  const data = user ? await loadCRMData(user) : null
  return <CRMApp initialSession={user ? serializeSession(user) : null} initialData={data} />
}
