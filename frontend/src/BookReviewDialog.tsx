import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useVoiceNote } from './useVoiceNote'
import type { BookReviewDraft } from './bookReviews'
import './BookReviewDialog.css'

type Props = { title: string; token?: string; page: number; onClose: () => void; onSave: (review: BookReviewDraft) => Promise<boolean> }

export default function BookReviewDialog({ title, token, page, onClose, onSave }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [rating, setRating] = useState(0)
  const [author, setAuthor] = useState('')
  const [review, setReview] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const voice = useVoiceNote(page, title, '', token)
  const phase = voice.recording?.phase
  const recording = phase === 'listening'
  const processing = phase === 'starting' || phase === 'stopping'
  const busy = saving || Boolean(phase)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !review.trim()) return
    setSaving(true)
    setError('')
    try {
      const saved = await onSave({ rating: rating || null, author: author.trim() || null, content: review.trim() })
      if (saved) onClose()
      else setError('Your review could not be saved. Please try again.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your review could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }
  function close() {
    if (saving) return
    voice.discard()
    onClose()
  }
  return <dialog ref={dialog} className="book-review-dialog" aria-labelledby="book-review-title"
    onCancel={(event) => { event.preventDefault(); close() }}>
    <form onSubmit={(event) => void submit(event)}>
      <header className="book-review-heading">
        <div>
          <h2 id="book-review-title">Review this book</h2>
          <p>Rate the book, then write or record your review.</p>
        </div>
        <button type="button" className="book-review-close" aria-label="Close review" disabled={saving} onClick={close}>×</button>
      </header>
      <section className="book-review-details" aria-label="Book details">
        <div className="book-review-row"><span>Book details</span><span className="book-review-badge">From your library</span></div>
        <div className="book-review-fields">
          <label>Book Name<input value={title} readOnly /></label>
          <label>Author Name<input value={author} maxLength={300} placeholder="Add author name" disabled={saving} onChange={(event) => setAuthor(event.target.value)} /></label>
        </div>
      </section>
      <fieldset className="book-review-rating" disabled={saving}>
        <legend>Rating <span>Choose 1 to 5 stars</span></legend>
        <div className="book-review-stars">
          {[1, 2, 3, 4, 5].map((value) => <label key={value} className={rating >= value ? 'is-filled' : ''}>
            <input type="radio" name="review-rating" value={value} checked={rating === value}
              aria-label={`${value} ${value === 1 ? 'star' : 'stars'}`} onChange={() => setRating(value)} />
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z" /></svg>
          </label>)}
        </div>
      </fieldset>
      <section className="book-review-writing">
        <label htmlFor="book-review-text">Review</label>
        <div className="book-review-editor">
          <textarea id="book-review-text" autoFocus required maxLength={9000} value={review} disabled={saving}
            placeholder="What stood out to you about this book?" onChange={(event) => setReview(event.target.value)} />
          {!phase && <button type="button" className="book-review-record" disabled={saving} onClick={() => void voice.startRecording()}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1m-7 8v4m-3 0h6" /></svg>Record voice
          </button>}
          {phase && <div className="book-review-recording">
            <p role="status">{recording ? `Recording… ${voice.elapsed}s / 29s` : processing ? 'Preparing your recording…' : 'Review your recording before adding it.'}</p>
            {recording && <button type="button" className="book-review-record" onClick={voice.stopRecording}>Stop recording</button>}
            {phase === 'review' && <>
              <textarea aria-label="Recorded review transcript" value={voice.transcript} maxLength={9000} onChange={(event) => voice.setTranscript(event.target.value)} />
              <button type="button" className="book-review-record" disabled={!voice.transcript.trim()} onClick={() => {
                setReview((current) => [current.trim(), voice.transcript.trim()].filter(Boolean).join('\n\n').slice(0, 9000))
                voice.discard()
              }}>Use recording</button>
              {voice.canRetry && !voice.transcript && <button type="button" className="book-review-record" onClick={voice.retry}>Retry</button>}
            </>}
            <button type="button" className="book-review-discard" onClick={voice.discard}>Discard recording</button>
          </div>}
        </div>
      </section>
      {(error || voice.error) && <p className="book-review-error" role="alert">{error || voice.error}</p>}
      <footer className="book-review-actions">
        <button type="submit" className="book-review-submit" disabled={busy || !review.trim()}>{saving ? 'Submitting…' : 'Submit review'}</button>
      </footer>
    </form>
  </dialog>
}
