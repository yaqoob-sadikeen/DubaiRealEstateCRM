'use server'

// Who can be @mentioned on a lead. Agents only see themselves in the staff list
// (and managers don't see the admin), so the note box asks the server: names and
// roles only, and only of people who can already open this lead.

import { fail, findLeadInScope, NOT_AVAILABLE, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { logError } from '@/lib/log'
import { mentionableFor } from '@/lib/mention-notify'

export type MentionablePerson = { id: string; name: string; role: string }

const ROLE_NAMES: Record<string, string> = { admin: 'Admin', manager: 'Manager', agent: 'Agent' }

export async function mentionableAction(leadId: string): Promise<ActionResult<MentionablePerson[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  try {
    const lead = await findLeadInScope(user, leadId)
    if (!lead) return fail(NOT_AVAILABLE)
    const people = await mentionableFor(lead, user.id)
    return { ok: true, data: people.map((person) => ({ id: person.id, name: person.name, role: ROLE_NAMES[person.role] ?? person.role })) }
  } catch (error) {
    logError('mentionableAction', error, { userId: user.id })
    return fail('Colleagues could not be loaded.')
  }
}
