import { useEffect, useEffectEvent, type FormEvent, type Ref } from 'react'
import { useVoiceNote } from './useVoiceNote'

type Props = {
  page: number
  bookTitle: string
  pageContent: string
  token?: string
  draft: string
  inputRef: Ref<HTMLInputElement>
  notebookOpen: boolean
  saving: boolean
  onDraftChange: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>
  onSaveVoice: (text: string, page: number) => Promise<boolean>
}

const waveform = [4, 8, 14, 22, 12, 26, 16, 10, 24, 18, 8, 20, 30, 16, 10, 24, 32, 14, 8, 18, 26, 12, 20, 30, 16, 10, 24, 14, 8, 16, 12, 8, 4, 4]

export default function ReaderNotesComposer({ page, bookTitle, pageContent, token, draft, inputRef, notebookOpen, saving, onDraftChange, onSubmit, onSaveVoice }: Props) {
  const voice = useVoiceNote(page, bookTitle, pageContent, token)
  const { recording, transcript, setTranscript, elapsed, error, startRecording, stopRecording, discard, retry, canRetry } = voice

  const stopWhenHidden = useEffectEvent(() => stopRecording())
  useEffect(() => {
    if (!notebookOpen && window.matchMedia('(max-width: 760px)').matches) stopWhenHidden()
  }, [notebookOpen])

  async function saveRecording(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (recording?.phase !== 'review' || !transcript.trim() || saving) return
    if (await onSaveVoice(transcript.trim(), recording.page)) discard()
  }

  if (!recording) return (
    <div className="reader-notes-composer">
      {error && <p className="reader-dictation-error" role="alert">{error}</p>}
      <form className="demo-note-form" onSubmit={onSubmit}>
        <label className="onboarding-sr-only" htmlFor="demo-note">Write a note for page {page}</label>
        <input ref={inputRef} id="demo-note" placeholder="Write a note…" value={draft} maxLength={2000}
          onChange={(event) => onDraftChange(event.target.value)} />
        <button className="reader-note-mic" type="button" aria-label="Dictate a note" title="Dictate a note"
          disabled={saving} onClick={() => void startRecording()}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1m-7 8v4m-3 0h6" /></svg>
        </button>
        <button className="demo-primary" disabled={!draft.trim() || saving}>{saving ? 'Adding…' : 'Add'}</button>
      </form>
    </div>
  )

  const reviewing = recording.phase === 'review'
  const listening = recording.phase === 'listening'
  const status = { starting: 'Starting microphone…', listening: 'Listening… (29 seconds max)', stopping: 'Dictate is preparing your note…', review: 'Review your note' }[recording.phase]
  return (
    <form className="reader-dictation" aria-label="Voice note" onSubmit={saveRecording}>
      <div className="reader-dictation-heading">
        <p role="status">{listening && <span aria-hidden="true" />} {status}</p>
        <span className="reader-dictation-time">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</span>
      </div>
      {!reviewing && <div className={`reader-dictation-wave${listening ? ' reader-dictation-wave-active' : ''}`} aria-hidden="true">
        {waveform.map((height, index) => <i key={index} style={{ height, animationDelay: `${index * -39}ms` }} />)}
      </div>}
      {reviewing && <textarea aria-label="Voice note transcript" value={transcript} maxLength={2000} rows={3}
        onChange={(event) => setTranscript(event.target.value)} />}
      {error && <p className="reader-dictation-error" role="alert">{error}</p>}
      <div className="reader-dictation-actions">
        <button type="button" className="demo-pill" disabled={saving} onClick={discard}>Discard</button>
        {listening && <button type="button" className="demo-pill" onClick={stopRecording}>
          <span className="reader-dictation-stop" aria-hidden="true" /> Stop
        </button>}
        {reviewing && !transcript && canRetry && <button type="button" className="demo-pill" onClick={retry}>Retry</button>}
        {reviewing && <button className="demo-primary" disabled={saving || !transcript.trim()}>{saving ? 'Saving…' : 'Save'}</button>}
      </div>
    </form>
  )
}
