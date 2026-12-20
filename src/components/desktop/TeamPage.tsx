'use client'

import { useState } from 'react'
import { Icon } from '@/components/Icon'
import { Role, team, type TeamMember } from '@/data/mockData'
import { SignOutEverywhere } from '@/components/realestate/SignedInDevices'
import { hierarchyOf } from '@/lib/hierarchy'
import { ProfilePhotoEditor } from '@/components/realestate/ProfilePhoto'
import { Avatar, EmptyState, PageHeader, sameId } from '@/components/desktop/shared'
import { confirmAction } from '@/components/confirm'

export function TeamPage({
  role,
  currentUserId,
  onAvatarChanged,
  members,
  openTasks,
  onAddUser,
  onUpdateMember,
  onSetManager,
}: {
  role: Role
  currentUserId: string | number
  onAvatarChanged: (memberId: string | number, avatarUrl: string | null) => void
  members: TeamMember[]
  /** Open tasks per member id. */
  openTasks: Map<string, number>
  onAddUser: (name: string, email: string, role: Role, managerId: string | number | null) => Promise<string | null>
  onUpdateMember: (member: TeamMember) => void
  /** Puts an agent under a manager (or none). */
  onSetManager: (agent: TeamMember, manager: TeamMember | null) => Promise<void>
}) {
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteName, setInviteName] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<Role>('Agent')
  const [inviteManager, setInviteManager] = useState('')
  const [selectedMember, setSelectedMember] = useState<TeamMember | null>(null)
  const [inviteError, setInviteError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const tree = hierarchyOf(members)
  const me = members.find((member) => sameId(member.id, currentUserId))
  const myTeam = role === 'Manager' ? tree.teams.find((team) => sameId(team.manager.id, currentUserId)) : undefined
  const setManager = async (agent: TeamMember, manager: TeamMember | null) => {
    setBusyId(String(agent.id))
    await onSetManager(agent, manager)
    setBusyId(null)
  }

  const card = (member: TeamMember, actions?: React.ReactNode) => (
    <section className="team-card" key={member.id} data-member={member.name}>
      <div className="team-card-head">
        <Avatar name={member.name} size="lg" src={member.avatarUrl} />
        <span className={`status ${member.active ? 'active' : ''}`}>{member.active ? 'Active' : 'Inactive'}</span>
      </div>
      <h2>{member.name}</h2>
      <span className="role-pill">{member.role}</span>
      <div className="language-list">
        {member.languages.map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
      <div className="team-stats">
        <div>
          <strong>{member.openLeads}</strong>
          <span>Open leads</span>
        </div>
        <div>
          <strong>{openTasks.get(String(member.id)) ?? 0}</strong>
          <span>Open tasks</span>
        </div>
      </div>
      {actions}
      <button className="outline-btn" onClick={() => setSelectedMember(member)}>
        View profile <Icon name="arrow" size={14} />
      </button>
    </section>
  )
  /** Admins move an agent to any manager (or none). */
  const managerSelect = (agent: TeamMember) => (
    <label className="team-manager-select">
      <span>Works under</span>
      <select
        aria-label={`Manager for ${agent.name}`}
        value={String(tree.teams.find((team) => team.agents.includes(agent))?.manager.id ?? '')}
        disabled={busyId === String(agent.id)}
        onChange={(event) =>
          void setManager(agent, tree.teams.find((team) => String(team.manager.id) === event.target.value)?.manager ?? null)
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
  )
  const teamAction = (agent: TeamMember, label: string, manager: TeamMember | null) => (
    <button
      className="team-move-btn"
      disabled={busyId === String(agent.id)}
      onClick={async () => {
        if (!manager && !(await confirmAction({ title: `Remove ${agent.name} from your team?`, message: 'Their leads stay with you.', confirmLabel: 'Remove', danger: true }))) return
        void setManager(agent, manager)
      }}
    >
      {label}
    </button>
  )

  return (
    <>
      <PageHeader title="Team" description="Manage your brokerage team and lead capacity.">
        {role === 'Admin' && (
          <button className="primary-btn" onClick={() => setInviteOpen(true)}>
            <Icon name="plus" /> Add user
          </button>
        )}
      </PageHeader>
      {role === 'Admin' && (
        <>
          <TeamSection title="Admin" note="Above every team. Admins don’t own leads.">
            {tree.admins.map((member) => card(member))}
          </TeamSection>
          {tree.teams.map((team) => (
            <TeamSection
              key={team.manager.id}
              title={`${team.manager.name}’s team`}
              note={`Manager and ${team.agents.length} agent${team.agents.length === 1 ? '' : 's'}`}
            >
              {card(team.manager)}
              {team.agents.map((agent) => card(agent, managerSelect(agent)))}
            </TeamSection>
          ))}
          <TeamSection
            title="Not under a manager"
            note="Agents who can’t see any leads until they join a manager’s team. New sign-ups start here."
          >
            {tree.unmanaged.length === 0 && <EmptyState title="Every agent works under a manager" />}
            {tree.unmanaged.map((agent) => card(agent, managerSelect(agent)))}
          </TeamSection>
        </>
      )}
      {role === 'Manager' && (
        <>
          <TeamSection
            title="Your team"
            note="You choose who works under you. An agent works under one manager at a time."
          >
            {me && card(me)}
            {myTeam?.agents.map((agent) => card(agent, teamAction(agent, 'Remove from my team', null)))}
          </TeamSection>
          <TeamSection title="Agents without a manager" note="Add one to your team to give them leads.">
            {tree.unmanaged.length === 0 && <EmptyState title="No agents are waiting for a manager" />}
            {tree.unmanaged.map((agent) => card(agent, me ? teamAction(agent, 'Add to my team', me) : null))}
          </TeamSection>
        </>
      )}
      {role === 'Agent' && <div className="team-grid">{members.map((member) => card(member))}</div>}
      {inviteOpen && (
        <>
          <button
            className="modal-scrim"
            onClick={() => setInviteOpen(false)}
            aria-label="Close invite"
          />
          <section className="desktop-modal" role="dialog" aria-modal="true">
            <div className="desktop-modal-head">
              <div>
                <span>TEAM ACCESS</span>
                <h2>Add staff member</h2>
              </div>
              <button onClick={() => setInviteOpen(false)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="desktop-modal-body">
              <label>
                Full name
                <input
                  autoFocus
                  value={inviteName}
                  onChange={(event) => setInviteName(event.target.value)}
                  placeholder="Staff member name"
                />
              </label>
              <label>
                Work email
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  placeholder="name@svishrealty.com"
                />
              </label>
              <label>
                Role
                <select
                  value={inviteRole}
                  onChange={(event) => setInviteRole(event.target.value as Role)}
                >
                  <option>Agent</option>
                  <option>Manager</option>
                  <option>Admin</option>
                </select>
              </label>
              {inviteRole === 'Agent' && (
                <label>
                  Works under
                  <select value={inviteManager} onChange={(event) => setInviteManager(event.target.value)}>
                    <option value="">No manager yet</option>
                    {tree.teams.map((team) => (
                      <option key={team.manager.id} value={String(team.manager.id)}>
                        {team.manager.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {inviteRole === 'Manager' && <p className="text-[length:calc(11px*var(--text-scale))] text-[var(--muted)]">A new manager starts with a team of their own.</p>}
            </div>
            <div className="desktop-modal-footer">
              {inviteError && (
                <p role="alert" className="mr-auto text-[length:calc(11px*var(--text-scale))] font-medium text-[var(--red-text)]">
                  {inviteError}
                </p>
              )}
              <button className="outline-btn" onClick={() => setInviteOpen(false)}>
                Cancel
              </button>
              <button
                className="primary-btn"
                onClick={async () => {
                  if (!inviteName.trim()) return setInviteError('Enter the staff member’s name.')
                  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail.trim())) {
                    return setInviteError('Enter a valid email address.')
                  }
                  const error = await onAddUser(
                    inviteName.trim(),
                    inviteEmail.trim(),
                    inviteRole,
                    inviteRole === 'Agent' && inviteManager ? inviteManager : null,
                  )
                  if (error) return setInviteError(error)
                  setInviteError('')
                  setInviteName('')
                  setInviteEmail('')
                  setInviteOpen(false)
                }}
              >
                Create user
              </button>
            </div>
          </section>
        </>
      )}
      {selectedMember && (
        <>
          <button
            className="modal-scrim"
            onClick={() => setSelectedMember(null)}
            aria-label="Close profile"
          />
          <section className="desktop-modal team-profile-modal" role="dialog" aria-modal="true">
            <div className="desktop-modal-head">
              <div>
                <span>TEAM PROFILE</span>
                <h2>{selectedMember.name}</h2>
              </div>
              <button onClick={() => setSelectedMember(null)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="team-profile-body">
              {role === 'Admin' || sameId(selectedMember.id, currentUserId) ? (
                <ProfilePhotoEditor
                  memberId={selectedMember.id}
                  name={selectedMember.name}
                  avatarUrl={selectedMember.avatarUrl}
                  avatarClassName="avatar avatar-lg"
                  onChange={(avatarUrl) => {
                    setSelectedMember({ ...selectedMember, avatarUrl })
                    onAvatarChanged(selectedMember.id, avatarUrl)
                  }}
                />
              ) : (
                <Avatar name={selectedMember.name} size="lg" src={selectedMember.avatarUrl} />
              )}
              <div>
                <span>Email</span>
                <strong>{selectedMember.email}</strong>
              </div>
              <div>
                <span>Languages</span>
                <strong>{selectedMember.languages.join(', ')}</strong>
              </div>
              <div>
                <span>Open leads</span>
                <strong>{selectedMember.openLeads}</strong>
              </div>
              <label>
                Role
                <select
                  value={selectedMember.role}
                  disabled={role !== 'Admin'}
                  onChange={(event) =>
                    setSelectedMember({
                      ...selectedMember,
                      role: event.target.value as Role,
                    })
                  }
                >
                  <option>Agent</option>
                  <option>Manager</option>
                  <option>Admin</option>
                </select>
              </label>
              <label className="profile-active-row">
                <span>Active account</span>
                <input
                  type="checkbox"
                  checked={selectedMember.active}
                  disabled={role !== 'Admin'}
                  onChange={(event) =>
                    setSelectedMember({ ...selectedMember, active: event.target.checked })
                  }
                />
              </label>
              {role === 'Admin' && !sameId(selectedMember.id, currentUserId) && (
                <SignOutEverywhere memberId={selectedMember.id} name={selectedMember.name} className="outline-btn" />
              )}
            </div>
            <div className="desktop-modal-footer">
              <button className="outline-btn" onClick={() => setSelectedMember(null)}>
                Close
              </button>
              {role === 'Admin' && (
                <button
                  className="primary-btn"
                  onClick={() => {
                    onUpdateMember(selectedMember)
                    setSelectedMember(null)
                  }}
                >
                  Save profile
                </button>
              )}
            </div>
          </section>
        </>
      )}
    </>
  )
}

/** One level of the hierarchy on the Team page. */
export function TeamSection({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section className="team-section" aria-label={title}>
      <div className="team-section-head">
        <h2>{title}</h2>
        <p>{note}</p>
      </div>
      <div className="team-grid">{children}</div>
    </section>
  )
}
