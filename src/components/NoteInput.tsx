'use client'

// The note box used on a lead (desktop and phone): type "@" to mention a
// colleague who can see the lead (they're notified when the note is saved), and
// tap the microphone to speak the note; it's typed on the device itself.

import { useEffect, useId, useRef, useState, type TextareaHTMLAttributes } from 'react'
import { activeMention, filterMentionable, insertMention, noteParts } from '@/lib/mentions'
import { appendSpoken, installVoice, startDictation, voiceSupport, type VoiceSupport } from '@/lib/speech'

type Person = { id: string | number; name: string; role?: string }

export function NoteInput({
  value,
  onChange,
  people = [],
  voice = true,
  className = '',
  placeholder,
  ...rest
}: {
  value: string
  onChange: (value: string) => void
  /** Colleagues who can be mentioned on this lead. */
  people?: Person[]
  voice?: boolean
} & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const listId = useId()
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null)
  const [active, setActive] = useState(0)
  const options = mention ? filterMentionable(people, mention.query) : []
  const open = Boolean(mention) && options.length > 0

  const track = (text: string, caret: number) => {
    const found = people.length ? activeMention(text, caret) : null
    setMention(found)
    setActive(0)
  }
  const choose = (person: Person) => {
    const textarea = ref.current
    if (!mention || !textarea) return
    const next = insertMention(value, mention.start, textarea.selectionStart ?? value.length, person.name)
    onChange(next.text)
    setMention(null)
    requestAnimationFrame(() => {
      textarea.focus()
      textarea.setSelectionRange(next.caret, next.caret)
    })
  }

  return (
    <div className="note-input">
      <textarea
        {...rest}
        ref={ref}
        className={className}
        placeholder={people.length && placeholder ? `${placeholder} Type @ to mention a colleague.` : placeholder}
        value={value}
        role={people.length ? 'combobox' : undefined}
        aria-autocomplete={people.length ? 'list' : undefined}
        aria-expanded={people.length ? open : undefined}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onChange={(event) => {
          onChange(event.target.value)
          track(event.target.value, event.target.selectionStart ?? event.target.value.length)
        }}
        onKeyDown={(event) => {
          if (open) {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const step = event.key === 'ArrowDown' ? 1 : -1
              setActive((index) => (index + step + options.length) % options.length)
              return
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
              event.preventDefault()
              choose(options[active])
              return
            }
            if (event.key === 'Escape') {
              event.stopPropagation()
              setMention(null)
              return
            }
          }
          rest.onKeyDown?.(event)
        }}
        onClick={(event) => track(value, event.currentTarget.selectionStart ?? value.length)}
        onBlur={(event) => {
          // Let a tap on a suggestion land first.
          window.setTimeout(() => setMention(null), 150)
          rest.onBlur?.(event)
        }}
      />
      {open && (
        <ul id={listId} role="listbox" aria-label="Mention a colleague" className="note-input__mentions">
          {options.map((person, index) => (
            <li
              key={person.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => {
                event.preventDefault()
                choose(person)
              }}
            >
              <strong>@{person.name}</strong>
              {person.role && <span>{person.role}</span>}
            </li>
          ))}
        </ul>
      )}
      {voice && <VoiceButton value={value} onChange={onChange} />}
    </div>
  )
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
    </svg>
  )
}

/** Speak instead of typing. Listening happens on the device; nothing is sent anywhere. */
function VoiceButton({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [support, setSupport] = useState<VoiceSupport | null>(null)
  const [listening, setListening] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [hearing, setHearing] = useState('')
  const [message, setMessage] = useState('')
  const stopRef = useRef<(() => void) | null>(null)
  const latest = useRef(value)
  latest.current = value

  useEffect(() => {
    let live = true
    void voiceSupport().then((found) => live && setSupport(found))
    return () => {
      live = false
      stopRef.current?.()
    }
  }, [])

  const begin = (lang: string) => {
    setMessage('')
    setHearing('')
    setListening(true)
    stopRef.current = startDictation(lang, {
      onText: (finished, now) => {
        if (finished) onChange(appendSpoken(latest.current, finished))
        setHearing(now)
      },
      onEnd: () => {
        setListening(false)
        setHearing('')
        stopRef.current = null
      },
      onError: setMessage,
    })
  }

  const press = async () => {
    if (listening) return stopRef.current?.()
    if (!support || support.state === 'unsupported') {
      setMessage('Voice typing on the device isn’t available in this browser. Tap the microphone on your keyboard to dictate instead.')
      return
    }
    if (support.state === 'download') {
      setPreparing(true)
      setMessage('Getting voice typing ready on this device (one-time download)…')
      const ok = await installVoice(support.lang)
      setPreparing(false)
      if (!ok) return setMessage('Voice typing couldn’t be set up. Use the microphone on your keyboard instead.')
      setSupport({ state: 'ready', lang: support.lang })
      begin(support.lang)
      return
    }
    begin(support.lang)
  }

  const label = listening ? 'Stop voice typing' : 'Speak the note (typed on this device)'
  return (
    <>
      <button
        type="button"
        className={`note-input__mic${listening ? ' is-listening' : ''}`}
        aria-label={label}
        title={label}
        aria-pressed={listening}
        disabled={preparing}
        onClick={() => void press()}
      >
        <MicIcon />
      </button>
      {(listening || message) && (
        <p className="note-input__status" role="status" aria-live="polite">
          {listening ? (hearing ? `Listening… “${hearing}”` : 'Listening… speak now, then tap the microphone to stop.') : message}
        </p>
      )}
    </>
  )
}

/** A saved note with @mentions of colleagues picked out. */
export function NoteText({ text, names }: { text: string; names: string[] }) {
  return (
    <>
      {noteParts(text, names).map((part, index) =>
        part.mention ? (
          <mark key={index} className="note-mention">
            {part.text}
          </mark>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  )
}
