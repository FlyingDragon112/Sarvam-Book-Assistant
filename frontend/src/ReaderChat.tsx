import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react'
import { authenticatedReaderRequest, type ReadCursor } from './apiClient'
import { furthestReadCursor } from './readingProgress'
import { useVoiceNote } from './useVoiceNote'
import './ReaderChat.css'

type Turn = { role: 'user' | 'assistant'; content: string }
type Reply = { answer: string; read_through_page: number; condensed: boolean }

export default function ReaderChat({ bookId, token, readUntil, isDemo, active }: {
  bookId: string; token?: string; readUntil?: ReadCursor; isDemo?: boolean; active: boolean
}) {
  const [messages, setMessages] = useState<Turn[]>([])
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [contextLabel, setContextLabel] = useState('Uses only your reading so far, including the current passage.')
  function receiveTranscript(text: string) {
    const combined = [question.trim(), text.trim()].filter(Boolean).join(' ')
    if (combined.length > 2000) throw new Error('The combined question exceeds 2,000 characters. Shorten the draft, then retry transcription.')
    setQuestion(combined)
  }
  const voice = useVoiceNote(readUntil?.source_page ?? 1, '', '', token, 'chat', receiveTranscript)
  const voiceBusy = Boolean(voice.recording && voice.recording.phase !== 'review')
  const discardVoice = useEffectEvent(() => voice.discard())
  useEffect(() => { if (!active) discardVoice() }, [active])
  const frontier = useRef(readUntil)
  const pending = useRef<AbortController | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  useEffect(() => { frontier.current = furthestReadCursor(frontier.current, readUntil) }, [readUntil])
  useEffect(() => () => pending.current?.abort(), [])
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }) }, [messages, busy])

  async function ask(text: string) {
    const trimmed = text.trim()
    if (!trimmed || pending.current || !frontier.current || voiceBusy) return
    setBusy(true)
    setError('')
    const controller = new AbortController()
    pending.current = controller
    try {
      const result = await authenticatedReaderRequest<Reply>(`/books/${bookId}/chat`, {
        question: trimmed, read_until: frontier.current,
        history: messages.slice(-10).map((turn) => ({ ...turn, content: turn.content.slice(0, 6000) })),
      }, controller.signal, token)
      if (controller.signal.aborted) return
      setMessages((current) => [...current, { role: 'user', content: trimmed }, { role: 'assistant', content: result.answer }])
      setContextLabel(`Based on reading through PDF page ${result.read_through_page}.${result.condensed ? ' Earlier passages were condensed to fit the model.' : ''}`)
      setQuestion('')
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not answer your question. Please retry.')
    } finally {
      if (pending.current === controller) {
        pending.current = null
        if (!controller.signal.aborted) setBusy(false)
      }
    }
  }

  function submit(event: FormEvent) { event.preventDefault(); void ask(question) }
  function cancel() { pending.current?.abort(); pending.current = null; setBusy(false) }

  return (
    <section className="reader-chat" aria-label="Book chatbot">
      <header><h2>Your reading companion</h2><p>{contextLabel}</p></header>
      {isDemo ? <p>Upload a PDF to ask questions about your book.</p> : <>
        <div className="reader-chat-prompts">
          {['Summarize what I’ve read so far', 'Explain the current passage'].map((prompt) => (
            <button type="button" className="demo-pill" key={prompt} disabled={busy || voiceBusy || !readUntil}
              onClick={() => void ask(prompt)}>{prompt}</button>
          ))}
        </div>
        <div className="reader-chat-messages" role="log" aria-label="Conversation" aria-live="polite">
          {!messages.length && <p>Ask a question in English or an Indian language.</p>}
          {messages.map((turn, index) => <article key={index} className={`reader-chat-message reader-chat-${turn.role}`}>
            <strong>{turn.role === 'user' ? 'You' : 'Pageling'}</strong><p>{turn.content}</p>
          </article>)}
          {busy && <p role="status">Reading your context and preparing an answer…</p>}
          <div ref={bottom} />
        </div>
        {error && <p className="reader-chat-error" role="alert">{error}</p>}
        <form onSubmit={submit}>
          <label className="onboarding-sr-only" htmlFor="reader-chat-question">Ask about your book</label>
          <textarea id="reader-chat-question" placeholder="Ask about your book…" rows={2} maxLength={2000}
            value={question} onChange={(event) => setQuestion(event.target.value)} disabled={busy || voiceBusy} />
          {voice.recording && <div className="reader-chat-voice">
            <p role="status">{voice.recording.phase === 'starting' ? 'Starting microphone…'
              : voice.recording.phase === 'listening' ? `Listening… ${voice.elapsed}s / 29s`
              : voice.recording.phase === 'stopping' ? 'Saaras is transcribing your question…' : 'Review the transcription error below.'}</p>
            <div>
              {voice.recording.phase === 'listening' && <button type="button" className="demo-pill" onClick={voice.stopRecording}>Stop recording</button>}
              {voice.recording.phase === 'review' && voice.canRetry && <button type="button" className="demo-pill" onClick={voice.retry}>Retry transcription</button>}
              <button type="button" className="demo-pill" onClick={voice.discard}>Discard recording</button>
            </div>
          </div>}
          {voice.error && <p className="reader-chat-error" role="alert">{voice.error}</p>}
          <div className="reader-chat-actions">
            <span>Chat stays in this reader session.</span>
            <button type="button" className="demo-pill reader-chat-mic" aria-label="Record a question" title="Record a question with Saaras"
              disabled={busy || Boolean(voice.recording) || !readUntil} onClick={() => void voice.startRecording()}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1m-7 8v4m-3 0h6" /></svg>
            </button>
            {busy ? <button type="button" className="demo-pill" onClick={cancel}>Cancel</button>
              : <button className="demo-primary" disabled={!question.trim() || !readUntil || voiceBusy}>Send</button>}
          </div>
        </form>
      </>}
    </section>
  )
}
