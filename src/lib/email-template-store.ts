import 'server-only'

// The company's email templates (Settings → Email), or the defaults until an
// admin saves their own. Used by the composer and the automatic follow-ups.

import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { workspaceSettings } from '@/db/schema'
import { cleanEmailTemplates, DEFAULT_EMAIL_TEMPLATES, type EmailTemplate } from '@/lib/email-templates'

export const EMAIL_TEMPLATES_KEY = 'email_templates'

export async function loadEmailTemplates(): Promise<EmailTemplate[]> {
  const [row] = await db
    .select({ value: workspaceSettings.value })
    .from(workspaceSettings)
    .where(eq(workspaceSettings.key, EMAIL_TEMPLATES_KEY))
    .limit(1)
  const saved = row ? cleanEmailTemplates(row.value) : null
  return saved?.ok && saved.templates.length ? saved.templates : DEFAULT_EMAIL_TEMPLATES
}
