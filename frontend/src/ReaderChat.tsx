import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react'
import { authenticatedReaderRequest, type ReadCursor } from './apiClient'
import { furthestReadCursor } from './readingProgress'
import { useVoiceNote } from './useVoiceNote'
import MisoSprite from './MisoSprite'
import { useReadingPet } from './petContext'
import { splitNarrationText, usePageNarration } from './usePageNarration'
import { explanationLanguages } from './wordMeanings'
import './ReaderChat.css'

type UserTurn = { role: 'user'; content: string; label?: string; related?: boolean }
type AssistantTurn = { role: 'assistant'; content: string; cursor: ReadCursor; related?: boolean }
type Turn = UserTurn | AssistantTurn
type Reply = { answer: string; related?: boolean }

const prompts = [
  { label: "Summarize what I've read so far" },
  { label: 'Explain the current passage' },
  { label: 'Quiz me' },
  { label: 'Tell me all the characters introduced till now' },
]
const replyLanguages = [{ code: 'en', name: 'English' }, ...explanationLanguages]

export default function ReaderChat({ bookId, token, readUntil, currentPage, completedAt, isDemo, active, onSaveNote }: {
  bookId: string; token?: string; readUntil?: ReadCursor; currentPage: number; completedAt?: string; isDemo?: boolean; active: boolean
  onSaveNote: (text: string, sourcePage: number) => Promise<boolean>
}) {
  const { pet } = useReadingPet()
  const [messages, setMessages] = useState<Turn[]>([])
  const [question, setQuestion] = useState('')
  const questionInput = useRef<HTMLInputElement>(null)
  const [hasAsked, setHasAsked] = useState(false)
  const [showPrompts, setShowPrompts] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [replyLanguagesByIndex, setReplyLanguagesByIndex] = useState<Record<number, string>>({})
  const [savingReply, setSavingReply] = useState<number | null>(null)
  const [savedReplies, setSavedReplies] = useState<number[]>([])
  const [speakingReply, setSpeakingReply] = useState<number | null>(null)
  const [translating, setTranslating] = useState(false)
  const replyTranslation = useRef<AbortController | null>(null)
  const translations = useRef(new Map<string, string>())
  const narration = usePageNarration({ bookId, sourcePage: 1, text: '' }, setError, token)
  const audioBusy = translating || narration.loading || narration.playing
  const [celebration, setCelebration] = useState<{ session: string; showing: boolean } | null>(null)
  if (completedAt && celebration?.session !== completedAt) {
    setCelebration({ session: completedAt, showing: true })
  }
  useEffect(() => {
    if (!celebration?.showing) return
    const timeout = window.setTimeout(() => setCelebration({ ...celebration, showing: false }), 1600)
    return () => window.clearTimeout(timeout)
  }, [celebration])
  function receiveTranscript(text: string) {
    const combined = [question.trim(), text.trim()].filter(Boolean).join(' ')
    if (combined.length > 2000) throw new Error('The combined question exceeds 2,000 characters. Shorten the draft, then retry transcription.')
    setQuestion(combined)
  }
  const voice = useVoiceNote(readUntil?.source_page ?? 1, '', '', token, 'chat', receiveTranscript)
  const voiceBusy = Boolean(voice.recording && voice.recording.phase !== 'review')
  useEffect(() => () => replyTranslation.current?.abort(), [])
  const frontier = useRef(readUntil)
  const pending = useRef<AbortController | null>(null)
  const feed = useRef<HTMLDivElement>(null)
  useEffect(() => { frontier.current = furthestReadCursor(frontier.current, readUntil) }, [readUntil])
  useEffect(() => () => pending.current?.abort(), [])
  useEffect(() => {
    if (active && (messages.length > 0 || busy || voice.recording)) {
      const surface = feed.current
      if (surface) surface.scrollTop = surface.scrollHeight
    }
  }, [active, messages, busy, voice.recording])

  async function ask(text: string, label?: string) {
    const trimmed = text.trim()
    const cursor = frontier.current
    if (isDemo || !trimmed || pending.current || !cursor || voiceBusy) return
    if (!hasAsked) {
      setHasAsked(true)
      setShowPrompts(false)
    }
    setBusy(true)
    setError('')
    const controller = new AbortController()
    pending.current = controller
    try {
      const result = await authenticatedReaderRequest<Reply>(`/books/${bookId}/chat`, {
        question: trimmed, read_until: cursor,
        history: messages.filter((turn) => turn.related !== false).slice(-10).map(({ role, content }) => ({ role, content: content.slice(0, 6000) })),
      }, controller.signal, token)
      if (controller.signal.aborted) return
      if (typeof result.answer !== 'string' || !/[\p{L}\p{N}]/u.test(result.answer)) {
        throw new Error(`${pet.name} returned a placeholder instead of an answer. Please send the question again.`)
      }
      setMessages((current) => [...current, { role: 'user', content: trimmed, label, related: result.related },
        { role: 'assistant', content: result.answer, cursor, related: result.related }])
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

  function stopReplyAudio() {
    replyTranslation.current?.abort()
    replyTranslation.current = null
    narration.onStop?.()
    setTranslating(false)
    setSpeakingReply(null)
  }

  const releaseInactiveMedia = useEffectEvent(() => {
    voice.discard()
    stopReplyAudio()
  })
  useEffect(() => {
    if (active) return
    const timeout = window.setTimeout(() => releaseInactiveMedia(), 0)
    return () => window.clearTimeout(timeout)
  }, [active])

  async function readAloud(turn: AssistantTurn, index: number) {
    if (audioBusy) {
      if (speakingReply === index) stopReplyAudio()
      return
    }
    setError('')
    setSpeakingReply(index)
    const language = replyLanguagesByIndex[index] ?? 'en'
    const languageName = replyLanguages.find(({ code }) => code === language)?.name ?? 'English'
    const cacheKey = `${index}:${language}`
    const original = turn.content.trim()
    const looksEnglish = /^[\p{Script=Latin}\p{P}\p{N}\p{Z}\p{S}\s]*$/u.test(original)
    const cached = translations.current.get(cacheKey)
    const speak = (text: string) => narration.onTogglePlayback({
      bookId, sourcePage: turn.cursor.source_page, text, language, rate: 1,
    })
    if (cached || (language === 'en' && looksEnglish)) {
      speak(cached ?? original)
      return
    }

    // Reuse the book chat API to translate this specific reply without adding a chat turn.
    const controller = new AbortController()
    replyTranslation.current = controller
    setTranslating(true)
    try {
      const translatedChunks: string[] = []
      for (const chunk of splitNarrationText(original)) {
        const result = await authenticatedReaderRequest<Reply>(`/books/${bookId}/chat`, {
          question: `Translate your previous message into ${languageName}. Preserve its meaning, structure, and page citations. Do not add new facts or spoilers. Return only the translation.`,
          read_until: turn.cursor,
          history: [{ role: 'assistant', content: chunk }],
        }, controller.signal, token)
        if (controller.signal.aborted) return
        if (result.related === false || !result.answer.trim()) throw new Error('Could not translate this reply. Please try again.')
        translatedChunks.push(result.answer.trim())
      }
      const translated = translatedChunks.join('\n\n')
      translations.current.set(cacheKey, translated)
      speak(translated)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not read this reply aloud.')
    } finally {
      if (replyTranslation.current === controller) {
        replyTranslation.current = null
        setTranslating(false)
      }
    }
  }

  async function saveReply(turn: AssistantTurn, index: number) {
    if (savingReply !== null || savedReplies.includes(index)) return
    setSavingReply(index)
    setError('')
    try {
      if (await onSaveNote(turn.content, turn.cursor.source_page)) {
        setSavedReplies((current) => [...current, index])
      } else {
        setError('Could not save this reply to Notes. Please try again.')
      }
    } catch {
      setError('Could not save this reply to Notes. Please try again.')
    } finally {
      setSavingReply(null)
    }
  }

  function submit(event: FormEvent) { event.preventDefault(); void ask(question) }
  function cancel() { pending.current?.abort(); pending.current = null; setBusy(false) }

  const canChat = !isDemo && Boolean(readUntil)
  const misoPose = celebration?.showing ? 'celebrating'
    : busy ? 'looking-up' : voice.recording?.phase === 'listening' ? 'listening' : 'reading'

  return (
    <section className="reader-chat" aria-label={`${pet.name} reading companion`}>
      <div className="reader-chat-feed" ref={feed}>
        <header>
          <h2>{pet.name}, your reading buddy</h2>
          <p>Read up to page {currentPage}. No spoilers.</p>
        </header>
        {hasAsked && (
          <button type="button" className="reader-chat-prompt-toggle" aria-expanded={showPrompts}
            aria-controls="reader-chat-prompts" onClick={() => setShowPrompts((current) => !current)}>
            {showPrompts ? 'Hide suggestions' : 'Show suggestions'}
          </button>
        )}
        <div id="reader-chat-prompts" className="reader-chat-prompts" hidden={!showPrompts}>
          {prompts.map(({ label }) => (
            <button type="button" className="demo-pill" key={label} disabled={!canChat || busy || voiceBusy}
              onClick={() => { setQuestion(label); questionInput.current?.focus() }}>{label}</button>
          ))}
        </div>
        <div className="reader-chat-messages" role="log" aria-label="Conversation" aria-live="polite">
          {messages.map((turn, index) => (
            <article key={index} className={`reader-chat-message reader-chat-${turn.role}`}>
              <strong>{turn.role === 'user' ? 'You' : pet.name}</strong>
              <p>{turn.role === 'user' ? turn.label ?? turn.content : turn.content}</p>
              {turn.role === 'assistant' && turn.related !== false && (
                <div className="reader-chat-reply-actions">
                  <button type="button" className="demo-pill"
                    disabled={voiceBusy || (audioBusy && speakingReply !== index)}
                    onClick={() => void readAloud(turn, index)}>
                    {speakingReply === index && audioBusy ? 'Stop reading' : 'Read aloud'}
                  </button>
                  <select aria-label="Read aloud language" value={replyLanguagesByIndex[index] ?? 'en'}
                    onChange={(event) => {
                      if (speakingReply === index) stopReplyAudio()
                      setReplyLanguagesByIndex((current) => ({ ...current, [index]: event.target.value }))
                    }}>
                    {replyLanguages.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
                  </select>
                  <button type="button" className="demo-pill" disabled={savingReply !== null || savedReplies.includes(index)}
                    onClick={() => void saveReply(turn, index)}>
                    {savedReplies.includes(index) ? 'Saved to Notes' : savingReply === index ? 'Saving…' : 'Save to note'}
                  </button>
                  {speakingReply === index && translating && <span role="status">Translating…</span>}
                  {speakingReply === index && narration.loading && <span role="status">Preparing audio…</span>}
                </div>
              )}
            </article>
          ))}
          {busy && <p role="status">Reading your context and preparing an answer…</p>}
        </div>
        {error && <p className="reader-chat-error" role="alert">{error}</p>}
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
      </div>
      <div className="reader-chat-dock">
        <form className="reader-chat-composer" onSubmit={submit}>
          <MisoSprite size={128} pose={misoPose} />
          <label className="onboarding-sr-only" htmlFor="reader-chat-question">Ask about your book</label>
          <input ref={questionInput} id="reader-chat-question" type="text" placeholder="Ask about your book..." maxLength={2000}
            value={question} onChange={(event) => setQuestion(event.target.value)} disabled={!canChat || busy || voiceBusy} />
          <button type="button" className="reader-chat-icon reader-chat-mic" aria-label="Record a question" title="Record a question with Saaras"
            disabled={!canChat || busy || Boolean(voice.recording)} onClick={() => { stopReplyAudio(); void voice.startRecording() }}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1m-7 8v4m-3 0h6" /></svg>
          </button>
          {busy ? <button type="button" className="reader-chat-icon reader-chat-send" onClick={cancel} aria-label="Cancel" title="Cancel">
            <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="1" /></svg>
          </button> : <button type="submit" className="reader-chat-icon reader-chat-send" aria-label="Send" title="Send"
            disabled={!canChat || !question.trim() || voiceBusy}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 19V5m-5 5 5-5 5 5" /></svg>
          </button>}
        </form>
      </div>
    </section>
  )
}
