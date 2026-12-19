/* From Uiverse.io by Smit-Prajapati - https://uiverse.io/Smit-Prajapati/quick-panther-98
   MIT License, Copyright (c) Smit-Prajapati (Smit Prajapati) */
'use client'

import { useId, type CSSProperties } from 'react'

/**
 * The Settings section list: a radio group with a glowing glider that slides to
 * the chosen section (Uiverse "quick-panther-98", in the app's burgundy). Real
 * radio inputs, so arrow keys move between sections. Styles: `.glider-radio` in
 * styles.css.
 */
export function SettingsNav({
  sections,
  value,
  onChange,
}: {
  sections: string[]
  value: string
  onChange: (section: string) => void
}) {
  const name = useId()
  const index = Math.max(0, sections.indexOf(value))
  return (
    <div
      className="glider-radio"
      role="radiogroup"
      aria-label="Settings sections"
      style={{ '--glider-total': sections.length, '--glider-index': index } as CSSProperties}
    >
      {sections.map((section) => (
        <label key={section} className={section === value ? 'is-checked' : ''}>
          <input type="radio" name={name} value={section} checked={section === value} onChange={() => onChange(section)} />
          <span>{section}</span>
        </label>
      ))}
      <div className="glider-radio-track" aria-hidden="true">
        <div className="glider-radio-glider" />
      </div>
    </div>
  )
}
