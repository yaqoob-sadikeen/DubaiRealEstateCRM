'use client'

// Pull down at the top of a phone screen to load the latest data, with
// "Updated 2 min ago" underneath so agents know how fresh the list is. The
// browser's own pull-to-refresh (which reloads the whole page) is switched off
// on phones in styles.css (overscroll-behavior-y), so this one takes its place.

import { useCallback, useEffect, useRef, useState } from 'react'

/** How far (px) to pull before letting go refreshes. */
export const PULL_TRIGGER = 64
const PULL_MAX = 96

/** "Updated just now", "Updated 4 min ago", "Updated 2 h ago". */
export function updatedLabel(at: number, now: number = Date.now()) {
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return 'Updated just now'
  if (minutes < 60) return `Updated ${minutes} min ago`
  return `Updated ${Math.floor(minutes / 60)} h ago`
}

export function PullToRefresh({
  onRefresh,
  lastSynced,
  demo,
  enabled,
}: {
  onRefresh: () => Promise<boolean>
  lastSynced: number
  demo: boolean
  /** Off while a sheet or dialog is open. */
  enabled: boolean
}) {
  const [pull, setPull] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [, setTick] = useState(0)
  const start = useRef<number | null>(null)
  const pullRef = useRef(0)

  // Keep "x min ago" current.
  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const run = useCallback(async () => {
    setBusy(true)
    setFailed(false)
    const ok = await onRefresh().catch(() => false)
    setBusy(false)
    if (!ok && !demo) setFailed(true)
  }, [onRefresh, demo])

  useEffect(() => {
    if (!enabled) return
    const onStart = (event: TouchEvent) => {
      // Only from the very top of the page, and not inside a sheet or dialog.
      const target = event.target instanceof Element ? event.target : null
      if (window.scrollY > 0 || busy || target?.closest('[role="dialog"], .m-sheet')) return
      start.current = event.touches[0].clientY
    }
    const onMove = (event: TouchEvent) => {
      if (start.current == null) return
      const distance = event.touches[0].clientY - start.current
      if (distance <= 0 || window.scrollY > 0) {
        pullRef.current = 0
        setPull(0)
        return
      }
      // Resistance: the further you pull, the slower it moves.
      pullRef.current = Math.min(PULL_MAX, distance * 0.5)
      setPull(pullRef.current)
    }
    const onEnd = () => {
      if (start.current == null) return
      start.current = null
      const trigger = pullRef.current >= PULL_TRIGGER
      pullRef.current = 0
      setPull(0)
      if (trigger) void run()
    }
    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: true })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
    return () => {
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
    }
  }, [enabled, busy, run])

  const ready = pull >= PULL_TRIGGER
  return (
    <>
      <div
        className={`m-ptr ${pull > 0 || busy ? 'is-visible' : ''}`}
        style={{ height: busy ? 44 : pull }}
        aria-hidden={!busy}
      >
        <span className={`m-ptr__icon ${busy ? 'is-spinning' : ready ? 'is-ready' : ''}`} />
        <span>{busy ? 'Refreshing…' : ready ? 'Release to refresh' : 'Pull to refresh'}</span>
      </div>
      <p className="m-updated" role="status" aria-live="polite">
        {busy
          ? 'Refreshing…'
          : demo
            ? 'Sample data on this device'
            : failed
              ? `Couldn’t refresh (offline?) · ${updatedLabel(lastSynced).toLowerCase()}`
              : updatedLabel(lastSynced)}
        {!busy && !demo && (
          <button type="button" onClick={() => void run()}>
            Refresh
          </button>
        )}
      </p>
    </>
  )
}
