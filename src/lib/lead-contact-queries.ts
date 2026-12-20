import 'server-only'

// Per-lead subqueries shared by the screens' lead list (crm-data) and the
// automatic follow-ups (follow-up-runner): the first contact and the client's
// last reply.

import { max, min, ne, sql } from 'drizzle-orm'
import { db } from '@/db'
import { activities } from '@/db/schema'

/** The first real contact (not a note) per lead, for response-time reports. */
export const firstContactByLead = db
  .select({ leadId: activities.leadId, first: min(activities.occurredAt).as('first') })
  .from(activities)
  .where(ne(activities.type, 'note'))
  .groupBy(activities.leadId)
  .as('first_contact')

/** When the client last took part, per lead (for the hot lead score). */
export const lastReplyByLead = db
  .select({ leadId: activities.leadId, replied: max(activities.occurredAt).as('replied') })
  .from(activities)
  .where(
    sql`(${activities.type} = 'meeting'
      or (${activities.type} = 'viewing' and ${activities.summary} <> 'Viewing no-show')
      or (${activities.type} = 'call' and coalesce(${activities.notes}, '') not regexp '^(no answer|call back later|wrong number)')
      or (${activities.type} = 'whatsapp' and ${activities.summary} like 'WhatsApp from %'))`,
  )
  .groupBy(activities.leadId)
  .as('last_reply')
