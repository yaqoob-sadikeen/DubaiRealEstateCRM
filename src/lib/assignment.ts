import 'server-only'

import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { leads, teams, users, type DbUser } from '@/db/schema'

const OPEN_STAGES = ['new', 'contacted', 'qualified', 'viewing', 'negotiation'] as const

/**
 * Picks the agent for a new lead in a team, following the team's routing mode
 * (off, round-robin, or least-busy). Returns null when routing is off or the
 * team has no active agents. Round-robin remembers who was last.
 */
export async function pickAgentForTeam(teamId: string): Promise<DbUser | null> {
  return db.transaction(async (tx) => {
    // Lock the team row so two leads arriving together don't pick the same "next" agent.
    const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).for('update').limit(1)
    if (!team || team.assignmentMode === 'off') return null
    const agents = await tx
      .select()
      .from(users)
      .where(and(eq(users.teamId, teamId), eq(users.role, 'agent'), eq(users.active, true)))
      .orderBy(asc(users.name), asc(users.id))
    if (agents.length === 0) return null

    let chosen: DbUser
    if (team.assignmentMode === 'round-robin') {
      const last = agents.findIndex((agent) => agent.id === team.lastAssignedUserId)
      chosen = agents[(last + 1) % agents.length]
    } else {
      const loads = await tx
        .select({ agentId: leads.assignedAgentId, open: count() })
        .from(leads)
        .where(
          and(
            inArray(
              leads.assignedAgentId,
              agents.map((agent) => agent.id),
            ),
            inArray(leads.stage, [...OPEN_STAGES]),
            isNull(leads.archivedAt),
          ),
        )
        .groupBy(leads.assignedAgentId)
      const openFor = (id: string) => loads.find((row) => row.agentId === id)?.open ?? 0
      chosen = agents.reduce((best, agent) => (openFor(agent.id) < openFor(best.id) ? agent : best))
    }
    await tx.update(teams).set({ lastAssignedUserId: chosen.id }).where(eq(teams.id, teamId))
    return chosen
  })
}

/**
 * Who owns a new lead nobody else took: the team's manager (first by name), or the
 * first admin when the team has no active manager. Leads are never left unassigned.
 */
export async function fallbackOwnerForTeam(teamId: string): Promise<DbUser | null> {
  const [manager] = await db
    .select()
    .from(users)
    .where(and(eq(users.teamId, teamId), eq(users.role, 'manager'), eq(users.active, true)))
    .orderBy(asc(users.name), asc(users.id))
    .limit(1)
  if (manager) return manager
  const [admin] = await db
    .select()
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.active, true)))
    .orderBy(asc(users.createdAt), asc(users.id))
    .limit(1)
  return admin ?? null
}

/** The team's routing choice for a new lead, or the team's manager when routing is off. */
export async function pickOwnerForTeam(teamId: string): Promise<DbUser | null> {
  return (await pickAgentForTeam(teamId)) ?? (await fallbackOwnerForTeam(teamId))
}
