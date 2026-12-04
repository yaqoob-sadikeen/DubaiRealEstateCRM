'use client'

// Floating panels (calendars, dropdown lists) rendered in a portal and anchored
// to a field, so they are never clipped by scrolling modals or drawers.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

/** Positions a portal popover under (or above) its anchor and keeps it there on scroll/resize. */
export function useFloating(open: boolean, anchor: React.RefObject<HTMLElement | null>, minWidth = 0) {
  const floating = useRef<HTMLDivElement>(null)
  // Fixed and shrink-wrapped from the first frame so its size can be measured correctly.
  const hidden: React.CSSProperties = {
    position: 'fixed',
    top: 0,
    left: 0,
    width: 'max-content',
    visibility: 'hidden',
  }
  const [style, setStyle] = useState<React.CSSProperties>(hidden)
  const update = useCallback(() => {
    const a = anchor.current?.getBoundingClientRect()
    const f = floating.current
    if (!a || !f) return
    const width = Math.max(f.offsetWidth, minWidth)
    const height = f.offsetHeight
    const below = a.bottom + 6
    const top = below + height > window.innerHeight - 8 && a.top - height - 6 > 8 ? a.top - height - 6 : below
    const left = Math.max(8, Math.min(a.left, window.innerWidth - width - 8))
    setStyle({
      position: 'fixed',
      top,
      left,
      width: 'max-content',
      minWidth: minWidth || undefined,
      maxWidth: window.innerWidth - 16,
      visibility: 'visible',
    })
  }, [anchor, minWidth])
  useLayoutEffect(() => {
    if (!open) {
      setStyle(hidden)
      return
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open, update])
  return { floating, style }
}

/** Closes a popover when the user clicks outside both the anchor and the popover, or presses Escape. */
export function useDismiss(
  open: boolean,
  close: () => void,
  refs: Array<React.RefObject<HTMLElement | null>>,
) {
  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node
      if (refs.some((ref) => ref.current?.contains(target))) return
      close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        close()
      }
    }
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, close, refs])
}

export const popoverClass =
  'z-[90] rounded-xl border border-[var(--line)] bg-[var(--picker-bg)] text-[var(--picker-text)] shadow-[0_18px_50px_rgb(11_11_13_/_0.18)]'
