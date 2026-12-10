import 'server-only'

import { and, eq, sql, type SQL } from 'drizzle-orm'
import {
  activities,
  bookingPayments,
  crmTasks,
  deals,
  leads,
  privateNotes,
  properties,
  protectedDocuments,
  users,
  viewings,
  type DbUser,
} from '@/db/schema'

// Who can see what. Every query for CRM data must combine its own filters with
// one of these scopes, e.g. `where(and(eq(leads.id, id), leadScope(user)))`.
//
//            | leads               | tasks              | documents | staff list
//   Admin    | all                 | all                | all       | all
//   Manager  | own team            | own team           | own team  | own team
//   Agent    | assigned to them    | assigned to them   | none      | only self
//
// Deals and viewings follow tasks: managers their team's, agents the ones they run.
//
// `undefined` means "no extra filter" (admins); NONE matches nothing.

export const NONE: SQL = sql`false`

export const isAdmin = (user: DbUser) => user.role === 'admin'
export const isAdminOrManager = (user: DbUser) => user.role === 'admin' || user.role === 'manager'

/** Leads: admins all; managers their team; agents only leads assigned to them in their team. */
export function leadScope(user: DbUser): SQL | undefined {
  if (isAdmin(user)) return undefined
  if (!user.teamId) return NONE
  if (user.role === 'manager') return eq(leads.teamId, user.teamId)
  return and(eq(leads.teamId, user.teamId), eq(leads.assignedAgentId, user.id))
}

/** Activities: anyone in the team (same as before). */
export function activityScope(user: DbUser): SQL | undefined {
  if (isAdmin(user)) return undefined
  return user.teamId ? eq(activities.teamId, user.teamId) : NONE
}

/** Booking payments: anyone in the team. */
export function paymentScope(user: DbUser): SQL | undefined {
  if (isAdmin(user)) return undefined
  return user.teamId ? eq(bookingPayments.teamId, user.teamId) : NONE
}

/** Tasks: managers see their team's; agents only their own. */
export function taskScope(user: DbUser): SQL | undefined {
  if (isAdmin(user)) return undefined
  if (!user.teamId) return NONE
  if (user.role === 'manager') return eq(crmTasks.teamId, user.teamId)
  return and(eq(crmTasks.teamId, user.teamId), eq(crmTasks.assigneeId, user.id))
}

/** Protected client documents: admins and the team's managers only. */
export function documentScope(user: DbUser): SQL | undefined {
  if (isAdmin(user)) return undefined
  if (user.role !== 'manager' || !user.teamId) return NONE
  return eq(protectedDocuments.teamId, user.teamId)
}

/** Private notes: only the person who wrote them, whatever their role. */
export function privateNoteScope(user: DbUser): SQL {
  return eq(privateNotes.ownerId, user.id)
}

/** Staff directory: admins everyone; managers their team; agents themselves. */
export function userScope(user: DbUser): SQL | undefined {
  if (isAdmin(user)) return undefined
  if (user.role === 'manager' && user.teamId) return eq(users.teamId, user.teamId)
  return eq(users.id, user.id)
}

/** Only admins and the lead's own team managers may delete leads. */
export function leadDeleteScope(user: DbUser): SQL | undefined {
  if (isAdmin(user)) return undefined
  if (user.role !== 'manager' || !user.teamId) return NONE
  return eq(leads.teamId, user.teamId)
}

/** Viewings: admins all; managers their team; agents the viewings they run. */
export function viewingScope(user: DbUser): SQL | undefined {
  if (isAdmin(user)) return undefined
  if (!user.teamId) return NONE
  if (user.role === 'manager') return eq(viewings.teamId, user.teamId)
  return and(eq(viewings.teamId, user.teamId), eq(viewings.agentId, user.id))
}

/** Property inventory is shared with all staff; editing: admins/managers, or whoever added it. */
export function propertyEditScope(user: DbUser): SQL | undefined {
  if (isAdminOrManager(user)) return undefined
  return eq(properties.createdById, user.id)
}

/** Deals: admins all; managers their team; agents the deals they run. */
export function dealScope(user: DbUser): SQL | undefined {
  if (isAdmin(user)) return undefined
  if (!user.teamId) return NONE
  if (user.role === 'manager') return eq(deals.teamId, user.teamId)
  return and(eq(deals.teamId, user.teamId), eq(deals.agentId, user.id))
}
