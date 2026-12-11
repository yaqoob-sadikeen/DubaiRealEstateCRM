'use client'

import { useEffect, useState } from 'react'
import type { DuplicateMatch } from '@/app/(frontend)/actions'
import { findDuplicatesAction } from '@/lib/crm-actions'
import { phoneKey } from '@/lib/phone'

/** Looks for existing leads with this phone (any format) or email, shortly after typing stops. */
export function useDuplicateCheck(phone: string, email: string, excludeId?: string | number | null) {
  const [matches, setMatches] = useState<DuplicateMatch[]>([])
  useEffect(() => {
    const key = phoneKey(phone)
    const cleanEmail = email.trim().toLowerCase()
    if (!key && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setMatches([])
      return
    }
    let cancelled = false
    const timer = window.setTimeout(async () => {
      const result = await findDuplicatesAction({
        phone,
        email: cleanEmail,
        excludeId: excludeId == null || String(excludeId).startsWith('new-') ? null : excludeId,
      })
      if (!cancelled) setMatches(result.ok ? result.data : [])
    }, 500)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [phone, email, excludeId])
  return matches
}

/** Warning shown in lead forms when the phone or email already belongs to a lead. */
export function DuplicateNotice({
  matches,
  onOpen,
}: {
  matches: DuplicateMatch[]
  onOpen?: (leadId: string) => void
}) {
  if (matches.length === 0) return null
  return (
    <div role="status" className="ui-scope rounded-lg border border-[var(--tone-amber-line)] bg-[var(--tone-amber-bg)] p-3 text-xs">
      <strong className="block !text-[var(--tone-amber-fg)]">Possible duplicate</strong>
      <ul className="mt-1 flex flex-col gap-1">
        {matches.map((match, index) => (
          <li key={match.id ?? `hidden-${index}`} className="!text-[var(--tone-amber-fg)]">
            {match.id ? (
              <>
                Same {match.matchedOn} as <b className="!text-[var(--tone-amber-fg)]">{match.name}</b> ({match.stage}, {match.agent}).{' '}
                {onOpen && (
                  <button type="button" className="font-semibold !text-[var(--tone-amber-fg)] underline" onClick={() => onOpen(match.id!)}>
                    Open it
                  </button>
                )}
              </>
            ) : (
              <>This {match.matchedOn} already belongs to a lead assigned to someone else. Check with your manager.</>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
