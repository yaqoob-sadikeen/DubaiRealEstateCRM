'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'
import TimeWheel from './TimeWheel'
import { popoverClass, useDismiss, useFloating } from '@/lib/floating'
import { addDaysToKey, dayLabel, dubaiDayKey, dubaiParts, isoFromDubai, isPast } from '@/lib/dubai-time'

/** A due date as a Dubai calendar day (YYYY-MM-DD) plus an optional 24h time (HH:mm). */
export type DueValue = { date: string; time: string }

// ---------- date & time helpers ----------

const pad = (n: number) => String(n).padStart(2, '0')

export const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const fromKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

const addDays = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)

/** "14:30" → "2:30 PM" */
export const formatTime = (time: string) => {
  const [h, m] = time.split(':').map(Number)
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`
}

/** Accepts "14:30", "2:30pm", "2:30 PM", "2pm", "230pm", "9" → "HH:mm", or null when invalid. */
export const parseTime = (input: string): string | null => {
  const text = input.trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, '')
  if (!text) return null
  const match = text.match(/^(\d{1,2})(?::?(\d{2}))?(am|pm|a|p)?$/)
  if (!match) return null
  let hours = Number(match[1])
  const minutes = match[2] ? Number(match[2]) : 0
  const meridiem = match[3]
  if (minutes > 59) return null
  if (meridiem) {
    if (hours < 1 || hours > 12) return null
    hours = (hours % 12) + (meridiem.startsWith('p') ? 12 : 0)
  } else if (hours > 23) return null
  return `${pad(hours)}:${pad(minutes)}`
}

/** Converts a due value (Dubai time) to an ISO timestamp. A date without a time is stored at midday. */
export const dueToISO = ({ date, time }: DueValue) => (date ? isoFromDubai(date, time || '12:00') : '')

/** Reads an ISO timestamp back into a due value in Dubai time. */
export const dueFromISO = (iso?: string | null): DueValue => {
  if (!iso) return { date: '', time: '' }
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return { date: '', time: '' }
  return dubaiParts(d)
}

/** "Today, 2:30 PM", "Tomorrow", "Mon, 8 Dec, 9:00 AM" */
export const formatDueLabel = ({ date, time }: DueValue) => {
  if (!date) return 'No due date'
  const label = dayLabel(date)
  return time ? `${label}, ${formatTime(time)}` : label
}

/** Which task section a due value belongs in right now. */
export const groupForDue = ({ date, time }: DueValue): 'Overdue' | 'Today' | 'Upcoming' => {
  if (!date) return 'Upcoming'
  if (isPast(isoFromDubai(date, time || '23:59'))) return 'Overdue'
  return date === dubaiDayKey() ? 'Today' : 'Upcoming'
}

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']


// ---------- calendar ----------

function Calendar({
  value,
  onPick,
}: {
  value: string
  onPick: (key: string) => void
}) {
  const todayKey = dubaiDayKey()
  const [month, setMonth] = useState(() => {
    const base = fromKey(value || todayKey)
    return new Date(base.getFullYear(), base.getMonth(), 1)
  })
  const days = useMemo(() => {
    const offset = (month.getDay() + 6) % 7 // Monday-first
    const start = addDays(month, -offset)
    return Array.from({ length: 42 }, (_, i) => addDays(start, i))
  }, [month])
  const shift = (delta: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + delta, 1))

  return (
    <div className="w-[272px] p-3">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          aria-label="Previous month"
          className="grid size-8 place-items-center rounded-lg hover:bg-[var(--picker-hover)]"
          onClick={() => shift(-1)}
        >
          <Icon name="chevron" size={15} className="rotate-180" />
        </button>
        <strong className="text-[length:calc(13px*var(--text-scale))]" aria-live="polite">
          {month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
        </strong>
        <button
          type="button"
          aria-label="Next month"
          className="grid size-8 place-items-center rounded-lg hover:bg-[var(--picker-hover)]"
          onClick={() => shift(1)}
        >
          <Icon name="chevron" size={15} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {WEEKDAYS.map((day) => (
          <span key={day} className="py-1 text-[length:calc(10px*var(--text-scale))] font-semibold text-[var(--muted)]">
            {day}
          </span>
        ))}
        {days.map((day) => {
          const key = dateKey(day)
          const selected = key === value
          const inMonth = day.getMonth() === month.getMonth()
          return (
            <button
              type="button"
              key={key}
              aria-label={day.toLocaleDateString('en-GB', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
              aria-pressed={selected}
              data-date={key}
              onClick={() => onPick(key)}
              className={[
                'grid h-8 place-items-center rounded-lg text-xs transition-colors',
                selected
                  ? 'bg-[var(--navy)] font-semibold text-white'
                  : key === todayKey
                    ? 'font-semibold text-[var(--navy)] ring-1 ring-[var(--navy)] ring-inset hover:bg-[var(--picker-hover)]'
                    : 'hover:bg-[var(--picker-hover)]',
                !inMonth && !selected ? 'opacity-40' : '',
              ].join(' ')}
            >
              {day.getDate()}
            </button>
          )
        })}
      </div>
      <div className="mt-2 flex gap-1.5 border-t border-[var(--line)] pt-2">
        {[
          ['Today', 0],
          ['Tomorrow', 1],
          ['Next week', 7],
        ].map(([label, offset]) => (
          <button
            type="button"
            key={label}
            className="flex-1 rounded-md border border-[var(--line)] px-1.5 py-1.5 text-[length:calc(11px*var(--text-scale))] font-medium hover:bg-[var(--picker-hover)]"
            onClick={() => onPick(addDaysToKey(todayKey, Number(offset)))}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

// ---------- time field + wheel ----------

/** Minutes the wheel steps by; arrow keys in the field move by 15. */
const WHEEL_STEP = 5
const ARROW_STEP = 15

/** "HH:mm" moved by a number of minutes, wrapping round midnight. */
const shiftTime = (time: string, minutes: number) => {
  const [h, m] = time.split(':').map(Number)
  const total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`
}

function TimeField({
  value,
  onChange,
  compact,
  large,
}: {
  value: string
  onChange: (time: string) => void
  compact?: boolean
  /** Phone forms: the wheel replaces the on-screen keyboard. */
  large?: boolean
}) {
  const panelId = useId()
  const wrapper = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(value ? formatTime(value) : '')
  const [typing, setTyping] = useState(false)
  const [error, setError] = useState('')
  const { floating, style } = useFloating(open, wrapper)

  // Keep the text in sync when the value changes from outside (e.g. form reset).
  useEffect(() => {
    if (!typing) setText(value ? formatTime(value) : '')
  }, [value, typing])

  /** Sets the time without closing the wheel (it follows every turn). */
  const setTime = (time: string) => {
    onChange(time)
    setText(formatTime(time))
    setTyping(false)
    setError('')
  }
  const commitTyped = () => {
    if (!typing) return
    if (!text.trim()) {
      onChange('')
      setTyping(false)
      setError('')
      return
    }
    const parsed = parseTime(text)
    if (parsed) setTime(parsed)
    else setError('Enter a time like 2:30 PM or 14:30')
  }
  const close = useCallback(() => setOpen(false), [])
  const dismissRefs = useMemo(() => [wrapper, floating], [floating])
  useDismiss(open, close, dismissRefs)

  return (
    <div ref={wrapper} className="relative">
      <div className="relative">
        <input
          ref={input}
          role="combobox"
          aria-label="Due time"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={panelId}
          aria-invalid={Boolean(error)}
          autoComplete="off"
          inputMode={large ? 'none' : undefined}
          placeholder="Time"
          value={text}
          className={`!pr-8 ${compact ? '!w-[104px]' : '!w-full'} ${error ? '!border-[var(--red)]' : ''}`}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            setText(event.target.value)
            setTyping(true)
            setError('')
          }}
          onBlur={() => {
            // Let a turn of the wheel land before validating typed text.
            window.setTimeout(() => {
              if (!floating.current?.contains(document.activeElement)) commitTyped()
            }, 120)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              // Later / earlier by 15 minutes, from the chosen time or 9:00 AM.
              event.preventDefault()
              setOpen(true)
              setTime(shiftTime(value || '09:00', event.key === 'ArrowDown' ? ARROW_STEP : -ARROW_STEP))
            } else if (event.key === 'Enter') {
              event.preventDefault()
              if (typing) commitTyped()
              else setOpen(false)
            } else if (event.key === 'Tab') {
              commitTyped()
              setOpen(false)
            }
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Show time wheel"
          className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded text-[var(--muted)] hover:bg-[var(--picker-hover)]"
          onClick={() => {
            setOpen(!open)
            input.current?.focus()
          }}
        >
          <Icon name="chevron" size={13} className="rotate-90" />
        </button>
      </div>
      {error && (
        <small role="alert" className="mt-1 block text-[length:calc(10px*var(--text-scale))] font-medium text-[var(--red)]">
          {error}
        </small>
      )}
      {open &&
        createPortal(
          <div
            ref={floating}
            id={panelId}
            role="dialog"
            aria-label="Choose time"
            style={style}
            className={`${popoverClass} time-wheel-panel p-2`}
          >
            <TimeWheel
              value={value || '09:00'}
              onChange={setTime}
              format="12h"
              minuteStep={WHEEL_STEP}
              rowHeight={36}
              fontSize={19}
              ariaLabel="Time"
            />
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2">
              <button
                type="button"
                className="rounded-md px-2.5 py-1.5 text-[length:calc(11px*var(--text-scale))] font-medium text-[var(--muted)] hover:bg-[var(--picker-hover)]"
                onClick={() => {
                  onChange('')
                  setText('')
                  setTyping(false)
                  setError('')
                  setOpen(false)
                  input.current?.focus()
                }}
              >
                Clear
              </button>
              <button
                type="button"
                className="rounded-md bg-[var(--navy)] px-3.5 py-1.5 text-[length:calc(11px*var(--text-scale))] font-semibold text-white"
                onClick={() => {
                  // The wheel shows 9:00 AM for an empty field: Done keeps it.
                  if (!value) setTime('09:00')
                  setOpen(false)
                }}
              >
                Done
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}

// ---------- combined picker ----------

export function DueDateTimePicker({
  value,
  onChange,
  compact = false,
  large = false,
}: {
  value: DueValue
  onChange: (value: DueValue) => void
  /** Single-row layout for tight spaces such as inline add rows. */
  compact?: boolean
  /** Touch-sized fields that match the mobile app's forms. */
  large?: boolean
}) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const { floating, style } = useFloating(open, anchor)
  const close = useCallback(() => setOpen(false), [])
  const dismissRefs = useMemo(() => [anchor, floating], [floating])
  useDismiss(open, close, dismissRefs)

  const dateText = value.date ? formatDueLabel({ date: value.date, time: '' }) : 'Pick a date'

  return (
    <div className={`flex items-start gap-2 ${compact ? '' : 'mt-[7px]'}`}>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={value.date ? `Due date: ${dateText}. Change date` : 'Pick a due date'}
        onClick={() => setOpen(!open)}
        className={[
          'flex shrink-0 items-center gap-2 border text-left',
          large
            ? 'h-[50px] min-w-0 flex-1 rounded-[10px] bg-[var(--m-card,var(--picker-bg))] px-3 text-base font-normal'
            : compact
              ? 'h-[38px] min-w-[128px] rounded-[7px] bg-[var(--picker-bg)] px-2.5 text-[length:calc(11px*var(--text-scale))]'
              : 'h-[41px] min-w-0 flex-1 rounded-[7px] bg-[var(--picker-bg)] px-2.5 text-[length:calc(11px*var(--text-scale))]',
          open
            ? 'border-[var(--gold)] ring-2 ring-[rgb(122_16_33_/_0.1)]'
            : large
              ? 'border-[var(--m-line,#ded8da)]'
              : 'border-[#ded8da]',
          value.date
            ? large
              ? 'text-[var(--m-text,var(--picker-text))]'
              : 'text-[var(--picker-text)]'
            : 'text-[var(--muted)]',
        ].join(' ')}
      >
        <Icon name="calendar" size={large ? 18 : 15} className="shrink-0 text-[var(--navy)]" />
        <span className="truncate">{dateText}</span>
      </button>
      <div className={compact ? '' : `${large ? 'w-[150px]' : 'w-[140px]'} shrink-0 [&_input]:!mt-0`}>
        <TimeField value={value.time} onChange={(time) => onChange({ ...value, time })} compact={compact} large={large} />
      </div>
      {open &&
        createPortal(
          <div
            ref={floating}
            role="dialog"
            aria-label="Choose due date"
            style={style}
            className={popoverClass}
          >
            <Calendar
              value={value.date}
              onPick={(date) => {
                onChange({ ...value, date })
                setOpen(false)
                anchor.current?.focus()
              }}
            />
          </div>,
          document.body,
        )}
    </div>
  )
}
