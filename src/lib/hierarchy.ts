// The brokerage hierarchy as the Team screens show it: the admin above everyone,
// then each manager with the agents in their team, then agents nobody manages yet.
// Client-safe (no server imports).

import type { TeamMember } from '@/data/mockData'

export type TeamGroup = { manager: TeamMember; agents: TeamMember[] }

export type Hierarchy = {
  admins: TeamMember[]
  teams: TeamGroup[]
  /** Agents in no team, or in a team without a manager: free for a manager to take on. */
  unmanaged: TeamMember[]
}

const byName = (a: TeamMember, b: TeamMember) => a.name.localeCompare(b.name)
const sameTeam = (a: TeamMember['teamId'], b: TeamMember['teamId']) => a != null && b != null && String(a) === String(b)

export function hierarchyOf(members: TeamMember[]): Hierarchy {
  const managers = members.filter((member) => member.role === 'Manager').sort(byName)
  const agents = members.filter((member) => member.role === 'Agent').sort(byName)
  const teams = managers.map((manager) => ({
    manager,
    agents: agents.filter((agent) => sameTeam(agent.teamId, manager.teamId)),
  }))
  const managed = new Set(teams.flatMap((team) => team.agents.map((agent) => String(agent.id))))
  return {
    admins: members.filter((member) => member.role === 'Admin').sort(byName),
    teams,
    unmanaged: agents.filter((agent) => !managed.has(String(agent.id))),
  }
}

/** The manager an agent works under, if any. */
export function managerOf(member: TeamMember, members: TeamMember[]): TeamMember | null {
  if (member.role !== 'Agent') return null
  return members.find((item) => item.role === 'Manager' && sameTeam(item.teamId, member.teamId)) ?? null
}
