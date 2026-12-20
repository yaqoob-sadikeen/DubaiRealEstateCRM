'use client'

// Small shared building blocks for the Phase 2 screens. They work on desktop
// and mobile and follow light/dark mode through the --ui-* tokens.

import { useEffect } from 'react'

export const btn = {
  primary:
    'inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--ui-accent)] px-4 py-2 text-sm font-semibold !text-white disabled:opacity-50',
  secondary:
    'inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--ui-line)] px-4 py-2 text-sm font-semibold disabled:opacity-50',
  small:
    'inline-flex items-center justify-center gap-1 rounded-md border border-[var(--ui-line)] px-2.5 py-1 text-xs font-semibold disabled:opacity-50',
  danger:
    'inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--tone-red-line)] px-4 py-2 text-sm font-semibold !text-[var(--tone-red-fg)] disabled:opacity-50',
}

export const inputClass =
  'w-full rounded-lg border border-[var(--ui-line)] bg-[var(--ui-surface)] px-3 py-2 text-sm font-normal outline-none focus:border-[var(--ui-accent)]'

/** Centered dialog on desktop, bottom sheet on phones. */
export function Dialog({
  title,
  onClose,
  children,
  footer,
  wide = false,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
  footer?: React.ReactNode
  wide?: boolean
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="ui-scope fixed inset-0 z-[90] flex items-end justify-center md:items-center">
      <button className="absolute inset-0 bg-black/45" onClick={onClose} aria-label="Close" />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-[var(--ui-surface)] shadow-xl md:rounded-2xl ${
          wide ? 'md:max-w-3xl' : 'md:max-w-lg'
        }`}
      >
        <header className="flex items-center justify-between gap-3 border-b border-[var(--ui-line)] px-5 py-3.5">
          <h2 className="text-base font-semibold !text-[var(--ui-accent-text)]">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-full px-2 text-xl leading-none">
            ×
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--ui-line)] px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            {footer}
          </footer>
        )}
      </section>
    </div>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-semibold">
      <span>{label}</span>
      {children}
      {hint && <small className="font-normal !text-[var(--ui-muted)]">{hint}</small>}
    </label>
  )
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-xs font-medium !text-[var(--tone-red-fg)]">
      {children}
    </p>
  )
}

/** Coloured pill, e.g. for a status. */
export function Pill({ tone = 'neutral', children }: { tone?: 'neutral' | 'green' | 'amber' | 'red' | 'blue'; children: React.ReactNode }) {
  const tones = {
    neutral: 'bg-[var(--tone-neutral-bg)] !text-[var(--tone-neutral-fg)]',
    green: 'bg-[var(--tone-green-bg)] !text-[var(--tone-green-fg)]',
    amber: 'bg-[var(--tone-amber-bg)] !text-[var(--tone-amber-fg)]',
    red: 'bg-[var(--tone-red-bg)] !text-[var(--tone-red-fg)]',
    blue: 'bg-[var(--tone-blue-bg)] !text-[var(--tone-blue-fg)]',
  }
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[length:calc(11px*var(--text-scale))] font-semibold ${tones[tone]}`}>{children}</span>
}
