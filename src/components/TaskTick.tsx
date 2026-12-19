/* From Uiverse.io by SelfMadeSystem - https://uiverse.io/SelfMadeSystem/green-bobcat-29
   MIT License, Copyright (c) SelfMadeSystem (SelfMadeSystem) */

/**
 * A task's tick box (Uiverse "green-bobcat-29"): the square's outline draws
 * itself into a tick when the task is done, with a green tick. A real checkbox
 * sits over the drawing, so it works with taps, clicks, the keyboard and screen
 * readers. Inside a <label>, the label names it; otherwise pass `label`.
 * Styles: `.task-tick` in styles.css (desktop and phone).
 */
export function TaskTick({
  checked,
  onChange,
  label,
  className = '',
}: {
  checked: boolean
  onChange: () => void
  label?: string
  className?: string
}) {
  return (
    <span className={`task-tick ${className}`}>
      <input type="checkbox" checked={checked} onChange={onChange} aria-label={label} />
      <svg viewBox="0 0 64 64" height="2em" width="2em" aria-hidden="true">
        <path
          d="M 0 16 V 56 A 8 8 90 0 0 8 64 H 56 A 8 8 90 0 0 64 56 V 8 A 8 8 90 0 0 56 0 H 8 A 8 8 90 0 0 0 8 V 16 L 32 48 L 64 16 V 8 A 8 8 90 0 0 56 0 H 8 A 8 8 90 0 0 0 8 V 56 A 8 8 90 0 0 8 64 H 56 A 8 8 90 0 0 64 56 V 16"
          pathLength="575.0541381835938"
          className="task-tick-path"
        />
      </svg>
    </span>
  )
}
