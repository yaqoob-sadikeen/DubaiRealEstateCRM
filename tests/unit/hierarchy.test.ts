import { describe, expect, it } from 'vitest'
import type { TeamMember } from '@/data/mockData'
import { assignableMembers } from '@/lib/crm-insights'
import { hierarchyOf, managerOf } from '@/lib/hierarchy'

const person = (id: string, role: TeamMember['role'], teamId: string | null, over: Partial<TeamMember> = {}): TeamMember => ({
  id,
  name: id,
  email: `${id}@example.test`,
  role,
  initials: id.slice(0, 2).toUpperCase(),
  languages: [],
  active: true,
  openLeads: 0,
  teamId,
  ...over,
})

describe('the brokerage hierarchy', () => {
  const staff = [
    person('boss', 'Admin', 'head-office'),
    person('mona', 'Manager', 't1'),
    person('zane', 'Manager', 't2'),
    person('amir', 'Agent', 't1'),
    person('bea', 'Agent', 't2'),
    person('cal', 'Agent', 't1'),
    person('dee', 'Agent', null),
    person('eve', 'Agent', 'head-office'), // a team with no manager
  ]

  it('puts the admin above each manager’s team, and lists agents nobody manages', () => {
    const tree = hierarchyOf(staff)
    expect(tree.admins.map((p) => p.id)).toEqual(['boss'])
    expect(tree.teams.map((t) => [t.manager.id, t.agents.map((a) => a.id)])).toEqual([
      ['mona', ['amir', 'cal']],
      ['zane', ['bea']],
    ])
    expect(tree.unmanaged.map((p) => p.id)).toEqual(['dee', 'eve'])
  })

  it('finds an agent’s manager', () => {
    expect(managerOf(staff[3], staff)?.id).toBe('mona')
    expect(managerOf(staff[6], staff)).toBeNull()
    expect(managerOf(staff[1], staff)).toBeNull()
  })

  it('never offers an admin, an inactive person or someone outside a team as a lead owner', () => {
    const owners = assignableMembers([...staff, person('gone', 'Agent', 't1', { active: false })]).map((p) => p.id)
    expect(owners).toEqual(['amir', 'bea', 'cal', 'eve', 'mona', 'zane'])
  })
})
