'use server'

// Server Action for the automatic stage changes in Settings → Pipeline & sources.
// Everyone sees which rules are on (they arrive with the CRM data); only the
// admin turns them on or off.

import { fail, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { logError } from '@/lib/log'
import { loadStageRules, saveStageRules } from '@/lib/stage-automation'
import { STAGE_RULES, normalizeStageRules, type StageRuleSettings } from '@/lib/stage-rules'

export async function saveStageRulesAction(input: StageRuleSettings): Promise<ActionResult<StageRuleSettings>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (user.role !== 'admin') return fail('Only administrators can change the automatic stage rules.')
  const rules = normalizeStageRules(input)
  try {
    const before = await loadStageRules()
    await saveStageRules(rules, user)
    const changes: Record<string, [unknown, unknown]> = {}
    for (const { key, label } of STAGE_RULES) {
      if (before[key] !== rules[key]) changes[label] = [before[key] ? 'on' : 'off', rules[key] ? 'on' : 'off']
    }
    if (Object.keys(changes).length) {
      await audit({
        actor: user,
        action: 'settings.stage_rules',
        entityType: 'settings',
        summary: 'Changed the automatic stage rules',
        changes,
      })
    }
    return { ok: true, data: rules }
  } catch (error) {
    logError('saveStageRulesAction', error, { userId: user.id })
    return fail('The rules could not be saved.')
  }
}
