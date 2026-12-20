'use client'

// Settings → Appearance (desktop and phone): pick the exact text size, from 90%
// to 150% in 5% steps, kept on this device. Applies as you slide.

import { useEffect, useId, useState } from 'react'
import {
  applyTextSize,
  readTextSize,
  TEXT_SIZE_DEFAULT,
  TEXT_SIZE_MAX,
  TEXT_SIZE_MIN,
  TEXT_SIZE_STEP,
  textSizeName,
} from '@/lib/text-size'
import { btn } from './ui'

export function TextSizeSetting() {
  const id = useId()
  const [size, setSize] = useState(TEXT_SIZE_DEFAULT)
  useEffect(() => setSize(readTextSize()), [])
  const change = (value: number) => setSize(applyTextSize(value))
  const fill = ((size - TEXT_SIZE_MIN) / (TEXT_SIZE_MAX - TEXT_SIZE_MIN)) * 100
  return (
    <section className="ui-scope text-size-setting flex flex-col gap-2" aria-labelledby={`${id}-label`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <label id={`${id}-label`} htmlFor={id} className="text-sm font-semibold">
          Text size
        </label>
        <output htmlFor={id} className="text-sm font-semibold" aria-live="polite">
          {size}% · {textSizeName(size)}
        </output>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className={btn.small}
          aria-label="Smaller text"
          disabled={size <= TEXT_SIZE_MIN}
          onClick={() => change(size - TEXT_SIZE_STEP)}
        >
          <span className="text-[length:calc(11px*var(--text-scale))]">A</span>
        </button>
        <input
          id={id}
          type="range"
          className="text-size-setting__range"
          min={TEXT_SIZE_MIN}
          max={TEXT_SIZE_MAX}
          step={TEXT_SIZE_STEP}
          value={size}
          aria-valuetext={`${size}%`}
          style={{ ['--fill' as string]: `${fill}%` }}
          onChange={(event) => change(Number(event.target.value))}
        />
        <button
          type="button"
          className={btn.small}
          aria-label="Larger text"
          disabled={size >= TEXT_SIZE_MAX}
          onClick={() => change(size + TEXT_SIZE_STEP)}
        >
          <span className="text-[length:calc(16px*var(--text-scale))]">A</span>
        </button>
      </div>
      <p className="text-sm">The quick brown fox: this is how notes, names and buttons will read.</p>
      <div className="flex flex-wrap items-center gap-2">
        <small className="!text-[var(--ui-muted)]">Only on this device. Layouts stay the same; only the text grows.</small>
        {size !== TEXT_SIZE_DEFAULT && (
          <button type="button" className={btn.small} onClick={() => change(TEXT_SIZE_DEFAULT)}>
            Reset to 100%
          </button>
        )}
      </div>
    </section>
  )
}
