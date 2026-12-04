'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { countryByIso, countryOptions, type Country } from '@/data/countries'
import { popoverClass, useDismiss, useFloating } from '@/lib/floating'
import { Icon } from './Icon'

const POPULAR = ['AE', 'IN', 'PK', 'LK', 'GB', 'RU', 'SA']

const normalise = (text: string) => text.toLowerCase().replace(/[\s()+-]/g, '')

/** Matches on name, dial code ("+44" or "44") and ISO code. */
const matches = (country: Country, query: string) => {
  const q = normalise(query)
  if (!q) return true
  return (
    normalise(country.name).includes(q) ||
    normalise(country.dial).startsWith(q) ||
    country.iso.toLowerCase() === q
  )
}

/**
 * Searchable country picker used for both a phone country code and a country
 * of residence. Opens as an anchored panel on desktop and a bottom sheet on mobile.
 */
export function CountryPicker({
  value,
  onChange,
  display,
  label,
  fallbackLabel,
  variant = 'popover',
  className = '',
}: {
  /** Selected country's ISO code ('' when the saved value isn't in the list). */
  value: string
  onChange: (iso: string) => void
  /** What the closed field shows: the dial code (+971) or the country name. */
  display: 'dial' | 'name'
  /** Accessible name, e.g. "Country code". */
  label: string
  /** Shown when `value` isn't in the list, e.g. an older lead's saved value. */
  fallbackLabel?: string
  variant?: 'popover' | 'sheet'
  className?: string
}) {
  const listId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const { floating, style } = useFloating(open && variant === 'popover', trigger, 280)
  const sheet = useRef<HTMLDivElement>(null)

  const close = useCallback(() => {
    setOpen(false)
    trigger.current?.focus()
  }, [])
  const dismissRefs = useMemo(() => [trigger, floating, sheet], [floating])
  useDismiss(open, close, dismissRefs)

  const selected = countryByIso(value)

  // Popular countries first (only while not searching), then the full A–Z list.
  const sections = useMemo(() => {
    if (query.trim()) {
      return [{ title: 'Results', items: countryOptions.filter((c) => matches(c, query)) }]
    }
    return [
      { title: 'Popular', items: POPULAR.map((iso) => countryByIso(iso)!) },
      { title: 'All countries', items: countryOptions },
    ]
  }, [query])
  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections])

  const optionId = (index: number) => `${listId}-opt-${index}`

  // On open: clear the search, focus it, and start on the selected country.
  useEffect(() => {
    if (!open) return
    setQuery('')
    const start = POPULAR.includes(value)
      ? POPULAR.indexOf(value)
      : POPULAR.length + countryOptions.findIndex((c) => c.iso === value)
    setActive(Math.max(0, start))
    requestAnimationFrame(() => search.current?.focus())
  }, [open, value])

  // Keep the highlighted row visible.
  useEffect(() => {
    if (!open) return
    document.getElementById(`${listId}-opt-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [active, open, listId])

  const choose = (country: Country) => {
    onChange(country.iso)
    close()
  }

  const triggerText = selected
    ? display === 'dial'
      ? selected.dial
      : selected.name
    : fallbackLabel || 'Select'

  const panel = (
    <>
      <div className="country-search">
        <Icon name="search" size={15} />
        <input
          ref={search}
          role="combobox"
          aria-label={`Search ${label.toLowerCase()}`}
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={flat.length ? optionId(active) : undefined}
          placeholder="Search country or code"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setActive((i) => Math.min(flat.length - 1, i + 1))
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              setActive((i) => Math.max(0, i - 1))
            } else if (event.key === 'Enter') {
              event.preventDefault()
              if (flat[active]) choose(flat[active])
            } else if (event.key === 'Tab') {
              setOpen(false)
            }
          }}
        />
      </div>
      <div id={listId} role="listbox" aria-label={label} className="country-list">
        {flat.length === 0 && <p className="country-empty">No countries match “{query}”</p>}
        {(() => {
          let index = -1
          return sections.map((section) =>
            section.items.length === 0 ? null : (
              <div key={section.title} role="group" aria-label={section.title}>
                <div className="country-group">{section.title}</div>
                {section.items.map((country) => {
                  index += 1
                  const i = index
                  const isSelected = country.iso === value
                  return (
                    <div
                      key={`${section.title}-${country.iso}`}
                      id={optionId(i)}
                      role="option"
                      aria-selected={isSelected}
                      data-iso={country.iso}
                      className={`country-option ${i === active ? 'is-active' : ''} ${isSelected ? 'is-selected' : ''}`}
                      onMouseMove={() => setActive(i)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => choose(country)}
                    >
                      <span>{country.name}</span>
                      <small>{country.dial}</small>
                      {isSelected && <Icon name="check" size={14} />}
                    </div>
                  )
                })}
              </div>
            ),
          )
        })()}
      </div>
    </>
  )

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${selected ? `${selected.name} ${selected.dial}` : triggerText}`}
        className={`country-trigger ${className}`}
        onClick={() => setOpen(!open)}
      >
        <span>{triggerText}</span>
        <Icon name="chevron" size={13} className="rotate-90 shrink-0 opacity-60" />
      </button>
      {open &&
        variant === 'popover' &&
        createPortal(
          <div
            ref={floating}
            style={style}
            className={`${popoverClass} country-panel w-[280px]`}
          >
            {panel}
          </div>,
          document.body,
        )}
      {open &&
        variant === 'sheet' &&
        createPortal(
          <div className="country-sheet-layer">
            <button type="button" className="country-sheet-scrim" aria-label="Close" onClick={close} />
            <div ref={sheet} className="country-sheet" role="dialog" aria-label={label}>
              <div className="country-sheet-head">
                <strong>{label}</strong>
                <button type="button" onClick={close} aria-label="Close">
                  <Icon name="x" size={18} />
                </button>
              </div>
              {panel}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}

