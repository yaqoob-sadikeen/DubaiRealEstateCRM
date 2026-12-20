'use client'

// Voice notes: speech turned into text ON THE DEVICE (the browser's on-device
// speech recognition, Chrome and Edge 139+), so what agents say about clients
// is never sent to a speech service. Where the device can't do that, the
// button explains how to use the keyboard's own microphone instead.
//
// The page must allow the microphone for itself (Permissions-Policy in
// next.config.ts: microphone=(self)).

type ResultList = ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>
type RecognitionEvent = { resultIndex: number; results: ResultList }
type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  processLocally?: boolean
  onresult: ((event: RecognitionEvent) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type RecognitionClass = {
  new (): Recognition
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>
  install?: (options: { langs: string[]; processLocally: boolean }) => Promise<boolean>
}

function recognitionClass(): RecognitionClass | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** Languages to try: the device's English variant, then US English. */
function languages() {
  const own = typeof navigator !== 'undefined' ? navigator.language : ''
  return [...new Set([own.toLowerCase().startsWith('en-') ? own : '', 'en-US'].filter(Boolean))]
}

export type VoiceSupport =
  /** Ready to listen on the device. */
  | { state: 'ready'; lang: string }
  /** The device can do it once the language pack is downloaded (by the browser, once). */
  | { state: 'download'; lang: string }
  /** Not on this device (or only through an online service, which we don't use). */
  | { state: 'unsupported' }

export async function voiceSupport(): Promise<VoiceSupport> {
  const Recognition = recognitionClass()
  if (!Recognition || typeof Recognition.available !== 'function') return { state: 'unsupported' }
  let download: string | null = null
  for (const lang of languages()) {
    try {
      const status = await Recognition.available({ langs: [lang], processLocally: true })
      if (status === 'available') return { state: 'ready', lang }
      if ((status === 'downloadable' || status === 'downloading') && !download) download = lang
    } catch {
      // Try the next language.
    }
  }
  return download ? { state: 'download', lang: download } : { state: 'unsupported' }
}

/** Downloads the on-device language pack (the browser shows its own progress). */
export async function installVoice(lang: string) {
  const Recognition = recognitionClass()
  if (!Recognition?.install) return false
  try {
    return await Recognition.install({ langs: [lang], processLocally: true })
  } catch {
    return false
  }
}

const ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone blocked. Allow the microphone for this site in the browser settings.',
  'service-not-allowed': 'Microphone blocked. Allow the microphone for this site in the browser settings.',
  'audio-capture': 'No microphone was found on this device.',
  'language-not-supported': 'Voice typing isn’t available in English on this device yet.',
  network: 'Voice typing needs the on-device language pack. Please try again.',
}

/**
 * Starts listening. `onText` gets each finished phrase (to add to the note) and
 * the words still being heard (to show live). Returns a function that stops.
 */
export function startDictation(
  lang: string,
  handlers: { onText: (finished: string, hearing: string) => void; onEnd: () => void; onError: (message: string) => void },
) {
  const Recognition = recognitionClass()
  if (!Recognition) {
    handlers.onError('Voice typing isn’t available in this browser.')
    handlers.onEnd()
    return () => undefined
  }
  const recognition = new Recognition()
  recognition.lang = lang
  recognition.continuous = true
  recognition.interimResults = true
  // Never fall back to an online speech service.
  recognition.processLocally = true
  recognition.onresult = (event) => {
    let finished = ''
    let hearing = ''
    for (let index = event.resultIndex; index < event.results.length; index++) {
      const result = event.results[index]
      if (result.isFinal) finished += result[0].transcript
      else hearing += result[0].transcript
    }
    handlers.onText(finished.trim(), hearing.trim())
  }
  recognition.onerror = (event) => {
    if (event.error === 'no-speech' || event.error === 'aborted') return
    handlers.onError(ERRORS[event.error] ?? 'Voice typing stopped. Please try again.')
  }
  recognition.onend = handlers.onEnd
  try {
    recognition.start()
  } catch {
    handlers.onError('Voice typing couldn’t start. Please try again.')
    handlers.onEnd()
  }
  return () => recognition.stop()
}

/** Adds a spoken phrase to the note: a space between, and a capital at the start of a sentence. */
export function appendSpoken(note: string, phrase: string) {
  const words = phrase.trim()
  if (!words) return note
  const trimmed = note.replace(/[ \t]+$/, '')
  const atLineStart = !trimmed || trimmed.endsWith('\n')
  const text = atLineStart || /[.!?]$/.test(trimmed) ? words.charAt(0).toUpperCase() + words.slice(1) : words
  return atLineStart ? `${trimmed}${text}` : `${trimmed} ${text}`
}
