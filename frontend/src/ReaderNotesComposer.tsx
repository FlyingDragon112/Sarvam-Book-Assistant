import { useEffect, useRef, useState, type FormEvent, type Ref } from 'react'

type Recognition = {
  continuous: boolean
  interimResults: boolean
  lang: string
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type RecognitionConstructor = new () => Recognition
type Recording = { page: number; phase: 'starting' | 'listening' | 'stopping' | 'review' }
type Props = {
  page: number
  draft: string
  inputRef: Ref<HTMLInputElement>
  notebookOpen: boolean
  saving: boolean
  onDraftChange: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>
  onSaveVoice: (text: string, page: number) => Promise<boolean>
}

const waveform = [4, 8, 14, 22, 12, 26, 16, 10, 24, 18, 8, 20, 30, 16, 10, 24, 32, 14, 8, 18, 26, 12, 20, 30, 16, 10, 24, 14, 8, 16, 12, 8, 4, 4]
const errors: Record<string, string> = {
  'not-allowed': 'Allow microphone access in your browser to dictate a note.',
  'service-not-allowed': 'Speech recognition is unavailable in this browser.',
  'audio-capture': 'Could not access a microphone. Check your audio input and try again.',
  'no-speech': 'No speech was detected. Try the microphone again.',
  network: 'Speech recognition couldn’t connect. Try again or type your note.',
}

export default function ReaderNotesComposer({ page, draft, inputRef, notebookOpen, saving, onDraftChange, onSubmit, onSaveVoice }: Props) {
  const [recording, setRecording] = useState<Recording | null>(null)
  const [transcript, setTranscript] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState('')
  const active = useRef<Recognition | null>(null)
  const startedAt = useRef(0)

  useEffect(() => () => {
    const recognizer = active.current
    active.current = null
    recognizer?.abort()
  }, [])

  useEffect(() => {
    if (!notebookOpen && window.matchMedia('(max-width: 760px)').matches) active.current?.stop()
  }, [notebookOpen])

  const listening = recording?.phase === 'listening'
  useEffect(() => {
    if (!listening) return
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 250)
    return () => window.clearInterval(timer)
  }, [listening])

  function startRecording() {
    if (active.current) return
    const speech = window as Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor }
    const SpeechRecognition = speech.SpeechRecognition ?? speech.webkitSpeechRecognition
    if (!SpeechRecognition) {
      setError('Voice dictation is unavailable in this browser. You can type your note.')
      return
    }

    const recognition = new SpeechRecognition()
    recognition.lang = navigator.language
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onstart = () => {
      if (active.current !== recognition) return
      startedAt.current = Date.now()
      setRecording((current) => current?.phase === 'starting' ? { ...current, phase: 'listening' } : current)
    }
    recognition.onresult = ({ results }) => {
      if (active.current !== recognition) return
      const text = Array.from(results, (result) => result[0].transcript.trim()).join(' ')
      setTranscript(text.slice(0, 2000))
    }
    recognition.onerror = (event) => {
      if (active.current === recognition && event.error !== 'aborted') {
        setError(errors[event.error] ?? 'Could not transcribe your note. Try again or type it.')
      }
    }
    recognition.onend = () => {
      if (active.current !== recognition) return
      active.current = null
      setRecording({ page, phase: 'review' })
    }

    active.current = recognition
    setTranscript('')
    setElapsed(0)
    setError('')
    setRecording({ page, phase: 'starting' })
    try {
      recognition.start()
    } catch {
      active.current = null
      setRecording(null)
      setError('Could not start the microphone. Try again or type your note.')
    }
  }

  function stopRecording() {
    if (!recording || !active.current) return
    setRecording({ ...recording, phase: 'stopping' })
    active.current.stop()
  }

  async function saveRecording(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (recording?.phase !== 'review' || !transcript.trim() || saving) return
    if (await onSaveVoice(transcript.trim(), recording.page)) {
      setRecording(null)
      setError('')
    }
  }

  if (!recording) return (
    <div className="reader-notes-composer">
      {error && <p className="reader-dictation-error" role="alert">{error}</p>}
      <form className="demo-note-form" onSubmit={onSubmit}>
        <label className="onboarding-sr-only" htmlFor="demo-note">Write a note for page {page}</label>
        <input ref={inputRef} id="demo-note" placeholder="Write a note…" value={draft} maxLength={2000}
          onChange={(event) => onDraftChange(event.target.value)} />
        <button className="reader-note-mic" type="button" aria-label="Dictate a note" title="Dictate a note"
          disabled={saving} onClick={startRecording}>
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <rect x="9" y="2" width="6" height="12" rx="3" />
            <path d="M5 10v1a7 7 0 0 0 14 0v-1m-7 8v4m-3 0h6" />
          </svg>
        </button>
        <button className="demo-primary" disabled={!draft.trim() || saving}>{saving ? 'Adding…' : 'Add'}</button>
      </form>
    </div>
  )

  const reviewing = recording.phase === 'review'
  const status = { starting: 'Starting microphone…', listening: 'Listening…', stopping: 'Finishing transcript…', review: 'Review your note' }[recording.phase]
  return (
    <form className="reader-dictation" aria-label="Voice note" onSubmit={saveRecording}>
      <div className="reader-dictation-heading">
        <p role="status">{listening && <span aria-hidden="true" />} {status}</p>
        <span className="reader-dictation-time">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</span>
      </div>
      {!reviewing && (
        <div className={`reader-dictation-wave${listening ? ' reader-dictation-wave-active' : ''}`} aria-hidden="true">
          {waveform.map((height, index) => <i key={index} style={{ height, animationDelay: `${index * -39}ms` }} />)}
        </div>
      )}
      {reviewing ? (
        <textarea aria-label="Voice note transcript" value={transcript} maxLength={2000} rows={2}
          placeholder="Your transcript will appear here." onChange={(event) => setTranscript(event.target.value)} />
      ) : <p className="reader-dictation-preview">{transcript || 'Speak to start your note.'}</p>}
      {error && <p className="reader-dictation-error" role="alert">{error}</p>}
      <div className="reader-dictation-actions">
        {reviewing ? (
          <button type="button" className="demo-pill" disabled={saving} onClick={() => { setRecording(null); setError('') }}>Discard</button>
        ) : (
          <button type="button" className="demo-pill" disabled={recording.phase === 'stopping'} onClick={stopRecording}>
            <span className="reader-dictation-stop" aria-hidden="true" /> Stop
          </button>
        )}
        <button className="demo-primary" disabled={!reviewing || !transcript.trim() || saving}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  )
}
