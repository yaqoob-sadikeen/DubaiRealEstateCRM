import 'server-only'

// The brokerage's hierarchy: the admin is above everyone; each manager runs one
// team; each agent works in at most one manager's team. A team is "a manager's
// team" when it has a manager; agents in no team, or in a team without one, are
// free for a manager to take on.

import { and, asc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import {
  activities,
  bookingPayments,
  crmTasks,
  deals,
  leads,
  protectedDocuments,
  teams,
  users,
  viewings,
  type DbUser,
} from '@/db/schema'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Db = typeof db | Tx

/** The manager who runs a team (the longest-serving one, should there ever be two). */
export async function managerOfTeam(teamId: string | null, conn: Db = db): Promise<DbUser | null> {
  if (!teamId) return null
  const [manager] = await conn
    .select()
    .from(users)
    .where(and(eq(users.teamId, teamId), eq(users.role, 'manager')))
    .orderBy(asc(users.createdAt), asc(users.id))
    .limit(1)
  return manager ?? null
}

/** A new, empty team for a manager ("Sara Khan’s team"). */
export async function createTeamFor(name: string, conn: Db = db): Promise<string> {
  const id = crypto.randomUUID()
  await conn.insert(teams).values({ id, name: `${name}’s team`.slice(0, 120) })
  return id
}

/** Moves leads, and everything filed under them, into another team. */
export async function moveLeadsToTeam(leadIds: string[], teamId: string, conn: Db = db) {
  if (leadIds.length === 0) return
  await conn.update(leads).set({ teamId }).where(inArray(leads.id, leadIds))
  await conn.update(activities).set({ teamId }).where(inArray(activities.leadId, leadIds))
  await conn.update(crmTasks).set({ teamId }).where(inArray(crmTasks.leadId, leadIds))
  await conn.update(protectedDocuments).set({ teamId }).where(inArray(protectedDocuments.leadId, leadIds))
  await conn.update(viewings).set({ teamId }).where(inArray(viewings.leadId, leadIds))
  await conn.update(deals).set({ teamId }).where(inArray(deals.leadId, leadIds))
  await conn.update(bookingPayments).set({ teamId }).where(inArray(bookingPayments.leadId, leadIds))
}

/**
 * Takes someone out of their team (to another team, or none). Their clients stay
 * with the old team and go to its manager; when the old team has no manager (or
 * they were its manager), the clients move with them. Open tasks follow the same
 * rule. Returns how many leads were handed over and how many moved.
 */
export async function leaveTeam(person: DbUser, newTeamId: string | null, conn: Db = db) {
  const oldTeamId = person.teamId
  if (!oldTeamId || oldTeamId === newTeamId) return { handedOver: 0, moved: 0, to: null as DbUser | null }
  const manager = await managerOfTeam(oldTeamId, conn)
  const heir = manager && manager.id !== person.id ? manager : null
  const owned = await conn
    .select({ id: leads.id })
    .from(leads)
    .where(and(eq(leads.teamId, oldTeamId), eq(leads.assignedAgentId, person.id)))
  const ids = owned.map((row) => row.id)
  if (heir) {
    if (ids.length) await conn.update(leads).set({ assignedAgentId: heir.id }).where(inArray(leads.id, ids))
    await conn
      .update(crmTasks)
      .set({ assigneeId: heir.id })
      .where(and(eq(crmTasks.teamId, oldTeamId), eq(crmTasks.assigneeId, person.id), eq(crmTasks.status, 'open')))
    return { handedOver: ids.length, moved: 0, to: heir }
  }
  if (newTeamId) {
    await moveLeadsToTeam(ids, newTeamId, conn)
    // Their own tasks not tied to a lead go with them too.
    await conn
      .update(crmTasks)
      .set({ teamId: newTeamId })
      .where(and(eq(crmTasks.teamId, oldTeamId), eq(crmTasks.assigneeId, person.id), eq(crmTasks.status, 'open')))
  }
  return { handedOver: 0, moved: newTeamId ? ids.length : 0, to: null }
}
