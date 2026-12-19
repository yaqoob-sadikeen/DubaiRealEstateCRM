/* From Uiverse.io by chase2k25 - https://uiverse.io/chase2k25/slimy-chipmunk-97
   MIT License, Copyright (c) chase2k25 (chandu.exe) */
'use client'

import { useId, type CSSProperties } from 'react'

/**
 * A glass segmented switch (Uiverse "slimy-chipmunk-97"): a springy glider
 * slides under the chosen option, silver, gold or platinum by position. Real
 * radio inputs cover each label, so taps, arrow keys and screen readers work.
 * Used for the phone's List / Board / Calendar switch. Styles: `.glass-radio-group`.
 */
export function GlassRadio<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly T[]
  value: T
  onChange: (value: T) => void
  label: string
}) {
  const name = useId()
  const index = Math.max(0, options.indexOf(value))
  return (
    <div
      className="glass-radio-group"
      role="radiogroup"
      aria-label={label}
      style={{ '--glass-count': options.length, '--glass-index': index } as CSSProperties}
    >
      {options.map((option) => (
        <label key={option} className={option === value ? 'is-checked' : ''}>
          <input type="radio" name={name} value={option} checked={option === value} onChange={() => onChange(option)} />
          <span>{option}</span>
        </label>
      ))}
      <div className="glass-glider" data-tone={index % 3} aria-hidden="true" />
    </div>
  )
}
