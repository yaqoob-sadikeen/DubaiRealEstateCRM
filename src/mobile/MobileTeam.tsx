'use client'

import { useState } from 'react'
import { Icon } from '@/components/Icon'
import { Role, TeamMember } from '@/data/mockData'
import { hierarchyOf, managerOf } from '@/lib/hierarchy'
import { ProfilePhotoEditor } from '@/components/realestate/ProfilePhoto'
import { SignOutEverywhere } from '@/components/realestate/SignedInDevices'
import { BottomSheet, MobileAvatar, sameId } from '@/mobile/parts'

export function MobileTeam({
  role,
  currentUserId,
  onAvatarChanged,
  members,
  openTasks,
  onAddUser,
  onUpdateMember,
  onSetManager,
  notify,
}: {
  role: Role
  currentUserId: string | number
  onAvatarChanged: (memberId: string | number, avatarUrl: string | null) => void
  members: TeamMember[]
  openTasks: Map<string, number>
  onAddUser: (name: string, email: string, role: Role, managerId: string | number | null) => Promise<string | null>
  onUpdateMember: (member: TeamMember) => void
  onSetManager: (agent: TeamMember, manager: TeamMember | null) => Promise<void>
  notify: (message: string) => void
}) {
  const [selected, setSelected] = useState<TeamMember | null>(null)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [newRole, setNewRole] = useState<Role>('Agent')
  const [newManager, setNewManager] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const tree = hierarchyOf(members)
  const me = members.find((member) => sameId(member.id, currentUserId))
  const myTeam = tree.teams.find((team) => sameId(team.manager.id, currentUserId))
  const selectedManager = selected ? managerOf(selected, members) : null
  const move = async (agent: TeamMember, manager: TeamMember | null) => {
    setBusy(true)
    await onSetManager(agent, manager)
    setBusy(false)
    setSelected(null)
  }
  const row = (member: TeamMember) => (
    <button className="m-card m-team-profile-card" onClick={() => setSelected(member)} key={member.id}>
      <MobileAvatar name={member.name} src={member.avatarUrl} />
      <div>
        <strong>{member.name}</strong>
        <span>
          {member.role}
          {member.active ? '' : ' · Waiting for approval'} · {openTasks.get(String(member.id)) ?? 0} open tasks
        </span>
      </div>
      <b>{member.openLeads}</b>
      <Icon name="chevron" />
    </button>
  )
  const group = (title: string, people: TeamMember[], empty?: string) => (
    <section className="m-team-group" aria-label={title} key={title}>
      <h2>{title}</h2>
      {people.length === 0 && empty && <p className="m-team-empty">{empty}</p>}
      {people.map(row)}
    </section>
  )
  return (
    <div className="m-page m-team-list">
      {role === 'Admin' && (
        <>
          {group('Admin', tree.admins)}
          {tree.teams.map((team) => group(`${team.manager.name}’s team`, [team.manager, ...team.agents]))}
          {group('Not under a manager', tree.unmanaged, 'Every agent works under a manager.')}
        </>
      )}
      {role === 'Manager' && (
        <>
          {group('Your team', [...(me ? [me] : []), ...(myTeam?.agents ?? [])])}
          {group('Agents without a manager', tree.unmanaged, 'No agents are waiting for a manager.')}
        </>
      )}
      {role === 'Agent' && members.map(row)}
      {role === 'Admin' && (
        <button className="m-primary" onClick={() => setAdding(true)}>
          <Icon name="plus" /> Add user
        </button>
      )}
      {selected && (
        <BottomSheet title="Team profile" onClose={() => setSelected(null)}>
          <div className="m-team-profile-sheet">
            {role === 'Admin' || String(selected.id) === String(currentUserId) ? (
              <ProfilePhotoEditor
                memberId={selected.id}
                name={selected.name}
                avatarUrl={selected.avatarUrl}
                avatarClassName="m-avatar m-profile-photo"
                onChange={(avatarUrl) => {
                  setSelected({ ...selected, avatarUrl })
                  onAvatarChanged(selected.id, avatarUrl)
                }}
              />
            ) : (
              <MobileAvatar name={selected.name} src={selected.avatarUrl} />
            )}
            <h2>{selected.name}</h2>
            <p>{selected.email}</p>
            <p>{selected.openLeads} open leads</p>
            {selected.role === 'Agent' && role === 'Admin' && (
              <label>
                Works under
                <select
                  aria-label={`Manager for ${selected.name}`}
                  disabled={busy}
                  value={String(selectedManager?.id ?? '')}
                  onChange={(event) =>
                    void move(selected, tree.teams.find((team) => String(team.manager.id) === event.target.value)?.manager ?? null)
                  }
                >
                  <option value="">No manager</option>
                  {tree.teams.map((team) => (
                    <option key={team.manager.id} value={String(team.manager.id)}>
                      {team.manager.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {selected.role === 'Agent' && role === 'Manager' && me && (
              sameId(selectedManager?.id, currentUserId) ? (
                <button className="m-secondary" disabled={busy} onClick={() => void move(selected, null)}>
                  Remove from my team
                </button>
              ) : !selectedManager ? (
                <button className="m-primary" disabled={busy} onClick={() => void move(selected, me)}>
                  Add to my team
                </button>
              ) : null
            )}
            <label>
              Role
              <select
                value={selected.role}
                disabled={role !== 'Admin'}
                onChange={(event) => setSelected({ ...selected, role: event.target.value as Role })}
              >
                <option>Agent</option>
                <option>Manager</option>
                <option>Admin</option>
              </select>
            </label>
            <label className="m-check-row">
              <input
                type="checkbox"
                checked={selected.active}
                disabled={role !== 'Admin'}
                onChange={(event) => setSelected({ ...selected, active: event.target.checked })}
              />
              Active account (can sign in)
            </label>
            {role === 'Admin' && (
              <button
                className="m-primary"
                onClick={() => {
                  onUpdateMember(selected)
                  setSelected(null)
                }}
              >
                Save profile
              </button>
            )}
            {role === 'Admin' && !sameId(selected.id, currentUserId) && (
              <SignOutEverywhere memberId={selected.id} name={selected.name} className="m-secondary" />
            )}
          </div>
        </BottomSheet>
      )}
      {adding && (
        <BottomSheet title="Add user" onClose={() => setAdding(false)} full>
          <form
            className="m-simple-form"
            onSubmit={async (event) => {
              event.preventDefault()
              if (!name.trim()) return setError('Enter a name.')
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Enter a valid email.')
              const result = await onAddUser(name.trim(), email.trim(), newRole, newRole === 'Agent' && newManager ? newManager : null)
              if (result) return setError(result)
              notify(`${name.trim()} added · they can sign in with ${email.trim()}`)
              setName('')
              setEmail('')
              setError('')
              setAdding(false)
            }}
          >
            <label>
              Full name
              <input value={name} onChange={(event) => setName(event.target.value)} required />
            </label>
            <label>
              Work email
              <input
                type="email"
                inputMode="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <label>
              Role
              <select value={newRole} onChange={(event) => setNewRole(event.target.value as Role)}>
                <option>Agent</option>
                <option>Manager</option>
                <option>Admin</option>
              </select>
            </label>
            {newRole === 'Agent' && (
              <label>
                Works under
                <select value={newManager} onChange={(event) => setNewManager(event.target.value)}>
                  <option value="">No manager yet</option>
                  {tree.teams.map((team) => (
                    <option key={team.manager.id} value={String(team.manager.id)}>
                      {team.manager.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {error && <p className="text-sm text-[var(--tone-red-fg)]">{error}</p>}
            <button className="m-primary">Create user</button>
          </form>
        </BottomSheet>
      )}
    </div>
  )
}
