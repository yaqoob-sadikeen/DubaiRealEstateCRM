import 'server-only'

// After a note is saved: records who was mentioned in it (lead_mentions) and
// tells them (push, if they want mention notifications). Only people who can
// open the lead count: the admins, the manager of the lead's team and its owner.

import { and, eq, ne, or } from 'drizzle-orm'
import { db } from '@/db'
import { leadMentions, users, type DbUser } from '@/db/schema'
import { audit } from '@/lib/audit'
import { mentionedIn } from '@/lib/mentions'
import { messages } from '@/lib/notifications'
import { pushLater, sendPush } from '@/lib/push'

type MentionLead = { id: string; name: string; teamId: string; assignedAgentId: string | null }

/** Who may be mentioned on a lead: active admins, the manager of its team and its owner (never `excludeId`). */
export async function mentionableFor(lead: MentionLead, excludeId: string) {
  const rows = await db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(
      and(
        eq(users.active, true),
        ne(users.id, excludeId),
        or(
          eq(users.role, 'admin'),
          and(eq(users.role, 'manager'), eq(users.teamId, lead.teamId)),
          lead.assignedAgentId ? eq(users.id, lead.assignedAgentId) : undefined,
        ),
      ),
    )
  return rows.sort((a, b) => a.name.localeCompare(b.name))
}

/** Returns the names of the colleagues mentioned. Never throws into the caller's save. */
export async function recordMentions(lead: MentionLead, activityId: string, notes: string, author: DbUser) {
  if (!notes.includes('@')) return []
  const people = await mentionableFor(lead, author.id)
  const mentioned = mentionedIn(notes, people)
  if (!mentioned.length) return []
  await db.insert(leadMentions).values(
    mentioned.map((person) => ({ activityId, leadId: lead.id, userId: person.id, authorId: author.id })),
  )
  pushLater(() =>
    sendPush(
      mentioned.map((person) => person.id),
      messages.mention({ id: lead.id, name: lead.name }, author.name),
      { kind: 'mentions' },
    ),
  )
  await audit({
    actor: author,
    action: 'lead.mention',
    entityType: 'lead',
    entityId: lead.id,
    teamId: lead.teamId,
    summary: `Mentioned ${mentioned.map((person) => person.name).join(', ')} in a note on ${lead.name}`,
  })
  return mentioned.map((person) => person.name)
}
