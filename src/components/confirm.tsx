'use client'

// In-app "Are you sure?" dialog, used instead of the browser's grey confirm box.
// Call it like window.confirm, but await it:
//
//   if (!(await confirmAction({ title: 'Archive Sara Ali?', confirmLabel: 'Archive', danger: true }))) return
//
// It follows the theme on desktop and phone (mounted inside .mobile-app there, so the
// phone's colour tokens apply), starts on Cancel so Enter never destroys anything by
// accident, keeps Tab inside, closes on Escape or a click outside (= Cancel) and puts
// focus back where it was.

import { useEffect, useId, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'

export type ConfirmOptions = {
  title: string
  /** One or two plain sentences on what happens. */
  message?: string
  /** The verb on the button, e.g. "Archive", "Delete", "Sign out". */
  confirmLabel: string
  cancelLabel?: string
  /** Red button for things that remove or end something. */
  danger?: boolean
}

let open: { root: Root; host: HTMLElement; finish: (value: boolean) => void } | null = null

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false)
  open?.finish(false) // only one at a time
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const host = document.createElement('div')
  host.className = 'ui-scope'
  ;(document.querySelector('.mobile-app') ?? document.body).appendChild(host)
  const root = createRoot(host)
  return new Promise<boolean>((resolve) => {
    const finish = (value: boolean) => {
      if (open?.host !== host) return
      open = null
      root.unmount()
      host.remove()
      if (returnFocus?.isConnected) returnFocus.focus()
      resolve(value)
    }
    open = { root, host, finish }
    root.render(<ConfirmDialog {...options} onDone={finish} />)
  })
}

function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger = false,
  onDone,
}: ConfirmOptions & { onDone: (value: boolean) => void }) {
  const id = useId()
  const box = useRef<HTMLElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    cancel.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onDone(false)
      }
      if (event.key === 'Tab' && box.current) {
        const buttons = [...box.current.querySelectorAll<HTMLButtonElement>('button')]
        const first = buttons[0]
        const last = buttons[buttons.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    // Capture, so Escape closes this dialog and not a drawer underneath it.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onDone])
  return (
    <div className="confirm-layer fixed inset-0 z-[120] flex items-end justify-center p-3 sm:items-center">
      <div className="absolute inset-0 bg-black/45" aria-hidden="true" onClick={() => onDone(false)} />
      <section
        ref={box}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={message ? `${id}-text` : undefined}
        data-confirm-dialog=""
        className="relative w-full max-w-[420px] rounded-2xl bg-[var(--ui-surface)] p-5 shadow-xl"
      >
        <h2 id={`${id}-title`} className="text-base font-semibold">
          {title}
        </h2>
        {message && (
          <p id={`${id}-text`} className="mt-1.5 text-sm leading-relaxed !text-[var(--ui-muted)]">
            {message}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            ref={cancel}
            type="button"
            className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[var(--ui-line)] px-4 py-2 text-sm font-semibold"
            onClick={() => onDone(false)}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            data-confirm-ok=""
            className={`inline-flex min-h-10 items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold ${
              danger ? 'confirm-danger' : 'confirm-go'
            }`}
            onClick={() => onDone(true)}
          >
            {confirmLabel}
          </button>
        </div>
      </section>
    </div>
  )
}
