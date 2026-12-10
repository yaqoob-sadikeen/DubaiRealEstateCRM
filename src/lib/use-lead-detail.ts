'use client'

import { useCallback, useEffect, useState } from 'react'
import { loadLeadDetailAction } from '@/lib/crm-actions'
import type { LeadDetailData } from '@/lib/crm-types'

/** Loads a lead's timeline, notes, documents and properties; reloads when the lead changes. */
export function useLeadDetail(leadId: string | number) {
  const [detail, setDetail] = useState<LeadDetailData | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    setLoading(true)
    const result = await loadLeadDetailAction(leadId)
    setLoading(false)
    if (result.ok) {
      setDetail(result.data)
      setError('')
    } else setError(result.error)
  }, [leadId])
  useEffect(() => {
    setDetail(null)
    void load()
  }, [load])
  return { detail, setDetail, error, loading, reload: load }
}

/** Pinned (favourite) leads, remembered per person on this device. */
export function usePinnedLeads(userId: string | number) {
  const key = `svish-pins:${userId}`
  const [pins, setPins] = useState<string[]>([])
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(key) || '[]')
      setPins(Array.isArray(stored) ? stored.map(String) : [])
    } catch {
      setPins([])
    }
  }, [key])
  const toggle = useCallback(
    (leadId: string | number) =>
      setPins((current) => {
        const id = String(leadId)
        const next = current.includes(id) ? current.filter((item) => item !== id) : [id, ...current].slice(0, 12)
        try {
          localStorage.setItem(key, JSON.stringify(next))
        } catch {
          // Storage blocked: pins just won't persist.
        }
        return next
      }),
    [key],
  )
  return { pins, toggle }
}
