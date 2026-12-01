import type { Access, FieldAccess, Where } from 'payload'

type CRMUser = {
  id: string | number
  collection?: string
  role?: 'admin' | 'manager' | 'agent'
  team?: string | number | { id: string | number }
}

const userFrom = (value: unknown) => value as CRMUser | null

export const isStaff = (user: unknown): user is CRMUser => {
  const staff = userFrom(user)
  return Boolean(staff && staff.collection === 'users' && staff.role)
}

const isCMSAdmin = (user: unknown) => userFrom(user)?.collection === 'admins'

export const isAdmin: Access = ({ req }) => {
  const user = userFrom(req.user)
  return Boolean(isCMSAdmin(user) || (user?.collection === 'users' && user.role === 'admin'))
}

export const isAdminField: FieldAccess = ({ req }) => {
  const user = userFrom(req.user)
  return Boolean(isCMSAdmin(user) || (user?.collection === 'users' && user.role === 'admin'))
}

export const isAdminOrManager: Access = ({ req }) => {
  const user = userFrom(req.user)
  return Boolean(
    isCMSAdmin(user) ||
    (user?.collection === 'users' && (user.role === 'admin' || user.role === 'manager')),
  )
}

export const staffOnly: Access = ({ req }) => isCMSAdmin(req.user) || isStaff(req.user)

export const ownProfileOrAdmin: Access = ({ req }) => {
  const user = userFrom(req.user)
  if (isCMSAdmin(user)) return true
  if (!isStaff(user)) return false
  if (user.role === 'admin') return true
  return { id: { equals: user.id } }
}

export const userDirectory: Access = ({ req }) => {
  const user = userFrom(req.user)
  if (isCMSAdmin(user)) return true
  if (!isStaff(user)) return false
  if (user.role === 'admin') return true
  const team = typeof user.team === 'object' ? user.team?.id : user.team
  if (user.role === 'manager' && team) {
    const where: Where = { team: { equals: team } }
    return where
  }
  const where: Where = { id: { equals: user.id } }
  return where
}

export const teamScoped: Access = ({ req }) => {
  const user = userFrom(req.user)
  if (isCMSAdmin(user)) return true
  if (!isStaff(user)) return false
  if (user.role === 'admin') return true
  const team = typeof user.team === 'object' ? user.team?.id : user.team
  if (!team) return false
  if (user.role === 'manager') {
    const where: Where = { team: { equals: team } }
    return where
  }
  const where: Where = {
    or: [{ team: { equals: team }, assignedAgent: { equals: user.id } }],
  }
  return where
}

export const teamOnly: Access = ({ req }) => {
  const user = userFrom(req.user)
  if (isCMSAdmin(user)) return true
  if (!isStaff(user)) return false
  if (user.role === 'admin') return true
  const team = typeof user.team === 'object' ? user.team?.id : user.team
  if (!team) return false
  const where: Where = { team: { equals: team } }
  return where
}

export const taskScoped: Access = ({ req }) => {
  const user = userFrom(req.user)
  if (isCMSAdmin(user)) return true
  if (!isStaff(user)) return false
  if (user.role === 'admin') return true
  const team = typeof user.team === 'object' ? user.team?.id : user.team
  if (!team) return false
  const where: Where =
    user.role === 'manager'
      ? { team: { equals: team } }
      : { and: [{ team: { equals: team } }, { assignee: { equals: user.id } }] }
  return where
}

export const managerTeamScoped: Access = ({ req }) => {
  const user = userFrom(req.user)
  if (isCMSAdmin(user)) return true
  if (!isStaff(user)) return false
  if (user.role === 'admin') return true
  if (user.role !== 'manager') return false
  const team = typeof user.team === 'object' ? user.team?.id : user.team
  if (!team) return false
  const where: Where = { team: { equals: team } }
  return where
}

export const teamManagersOnly: Access = ({ req }) => {
  const user = userFrom(req.user)
  if (isCMSAdmin(user)) return true
  if (!isStaff(user)) return false
  if (user.role === 'admin') return true
  if (user.role !== 'manager') return false
  const team = typeof user.team === 'object' ? user.team?.id : user.team
  return team ? { team: { equals: team } } : false
}

export const ownPrivateNotes: Access = ({ req }) => {
  const user = userFrom(req.user)
  if (!isStaff(user)) return false
  return { owner: { equals: user.id } }
}
