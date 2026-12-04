'use client'

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'
import { popoverClass, useDismiss, useFloating } from '@/lib/floating'

/** A due date as a local calendar day (YYYY-MM-DD) plus an optional 24h time (HH:mm). */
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

/** Converts a due value to an ISO timestamp. A date without a time is stored at midday. */
export const dueToISO = ({ date, time }: DueValue) => {
  if (!date) return ''
  const day = fromKey(date)
  const [h, m] = (time || '12:00').split(':').map(Number)
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).toISOString()
}

/** Reads an ISO timestamp back into a due value (local time). */
export const dueFromISO = (iso?: string | null): DueValue => {
  if (!iso) return { date: '', time: '' }
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return { date: '', time: '' }
  return { date: dateKey(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }
}

/** "Today, 2:30 PM", "Tomorrow", "Mon, 8 Dec, 9:00 AM" */
export const formatDueLabel = ({ date, time }: DueValue) => {
  if (!date) return 'No due date'
  const day = fromKey(date)
  const today = new Date()
  const key = dateKey(day)
  const dayLabel =
    key === dateKey(today)
      ? 'Today'
      : key === dateKey(addDays(today, 1))
        ? 'Tomorrow'
        : key === dateKey(addDays(today, -1))
          ? 'Yesterday'
          : day.toLocaleDateString('en-GB', {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              ...(day.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}),
            })
  return time ? `${dayLabel}, ${formatTime(time)}` : dayLabel
}

/** Which task section a due value belongs in right now. */
export const groupForDue = ({ date, time }: DueValue): 'Overdue' | 'Today' | 'Upcoming' => {
  if (!date) return 'Upcoming'
  const day = fromKey(date)
  const [h, m] = (time || '23:59').split(':').map(Number)
  const due = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m)
  if (due < new Date()) return 'Overdue'
  return date === dateKey(new Date()) ? 'Today' : 'Upcoming'
}

const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => `${pad(Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`)
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']


// ---------- calendar ----------

function Calendar({
  value,
  onPick,
}: {
  value: string
  onPick: (key: string) => void
}) {
  const todayKey = dateKey(new Date())
  const [month, setMonth] = useState(() => {
    const base = value ? fromKey(value) : new Date()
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
        <strong className="text-[13px]" aria-live="polite">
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
          <span key={day} className="py-1 text-[10px] font-semibold text-[var(--muted)]">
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
            className="flex-1 rounded-md border border-[var(--line)] px-1.5 py-1.5 text-[11px] font-medium hover:bg-[var(--picker-hover)]"
            onClick={() => onPick(dateKey(addDays(new Date(), Number(offset))))}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

// ---------- time combobox ----------

function TimeField({
  value,
  onChange,
  compact,
}: {
  value: string
  onChange: (time: string) => void
  compact?: boolean
}) {
  const listId = useId()
  const wrapper = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(value ? formatTime(value) : '')
  const [typing, setTyping] = useState(false)
  const [error, setError] = useState('')
  const [active, setActive] = useState(-1)
  const { floating, style } = useFloating(open, wrapper, wrapper.current?.offsetWidth ?? 0)

  // Keep the text in sync when the value changes from outside (e.g. form reset).
  useEffect(() => {
    if (!typing) setText(value ? formatTime(value) : '')
  }, [value, typing])

  const options = useMemo(() => {
    const query = typing ? text.trim().toLowerCase().replace(/\s+/g, '') : ''
    const filtered = query
      ? TIME_OPTIONS.filter((t) => formatTime(t).toLowerCase().replace(/\s+/g, '').startsWith(query))
      : TIME_OPTIONS
    const typed = typing ? parseTime(text) : null
    return typed && !filtered.includes(typed) ? [typed, ...filtered] : filtered
  }, [text, typing])

  const commit = (time: string) => {
    onChange(time)
    setText(formatTime(time))
    setTyping(false)
    setError('')
    setActive(-1)
    setOpen(false)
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
    if (parsed) commit(parsed)
    else setError('Enter a time like 2:30 PM or 14:30')
  }
  const close = useCallback(() => setOpen(false), [])
  const dismissRefs = useMemo(() => [wrapper, floating], [floating])
  useDismiss(open, close, dismissRefs)

  // When the list opens, scroll the selected time (or 9:00 AM) into view.
  useLayoutEffect(() => {
    if (!open || !floating.current) return
    const target =
      floating.current.querySelector<HTMLElement>('[aria-selected="true"]') ??
      floating.current.querySelector<HTMLElement>('[data-time="09:00"]')
    if (target) floating.current.scrollTop = target.offsetTop - 4
  }, [open, floating])

  return (
    <div ref={wrapper} className="relative">
      <div className="relative">
        <input
          ref={input}
          role="combobox"
          aria-label="Due time"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-invalid={Boolean(error)}
          autoComplete="off"
          placeholder="Time"
          value={text}
          className={`!pr-8 ${compact ? '!w-[104px]' : '!w-full'} ${error ? '!border-[var(--red)]' : ''}`}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setText(event.target.value)
            setTyping(true)
            setError('')
            setOpen(true)
            setActive(event.target.value.trim() ? 0 : -1)
          }}
          onBlur={() => {
            // Let a click on an option land before validating typed text.
            window.setTimeout(() => {
              if (!floating.current?.contains(document.activeElement)) commitTyped()
            }, 120)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              setOpen(true)
              const step = event.key === 'ArrowDown' ? 1 : -1
              setActive((i) => {
                // Start from the selected time, or 9:00 AM, rather than midnight.
                if (i < 0) {
                  const start = options.indexOf(value || '09:00')
                  return start >= 0 ? start : 0
                }
                return Math.min(options.length - 1, Math.max(0, i + step))
              })
            } else if (event.key === 'Enter') {
              event.preventDefault()
              if (open && active >= 0 && options[active]) commit(options[active])
              else commitTyped()
            } else if (event.key === 'Tab') {
              commitTyped()
              setOpen(false)
            }
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Show times"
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
        <small role="alert" className="mt-1 block text-[10px] font-medium text-[var(--red)]">
          {error}
        </small>
      )}
      {open &&
        createPortal(
          <div
            ref={floating}
            id={listId}
            role="listbox"
            aria-label="Times"
            style={style}
            className={`${popoverClass} max-h-56 overflow-y-auto p-1`}
          >
            {options.length === 0 && (
              <p className="px-3 py-2 text-xs text-[var(--muted)]">No matching times</p>
            )}
            {options.map((time, index) => (
              <button
                type="button"
                role="option"
                key={time}
                data-time={time}
                aria-selected={time === value}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => commit(time)}
                className={[
                  'block w-full rounded-md px-3 py-1.5 text-left text-xs',
                  time === value ? 'bg-[var(--navy)] font-semibold text-white' : '',
                  index === active && time !== value ? 'bg-[var(--picker-hover)]' : '',
                  time !== value ? 'hover:bg-[var(--picker-hover)]' : '',
                ].join(' ')}
              >
                {formatTime(time)}
              </button>
            ))}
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
              ? 'h-[38px] min-w-[128px] rounded-[7px] bg-[var(--picker-bg)] px-2.5 text-[11px]'
              : 'h-[41px] min-w-0 flex-1 rounded-[7px] bg-[var(--picker-bg)] px-2.5 text-[11px]',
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
        <TimeField value={value.time} onChange={(time) => onChange({ ...value, time })} compact={compact} />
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
