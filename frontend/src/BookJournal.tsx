import { useEffect, useState } from 'react'
import { loadBookReviews, type BookReview } from './bookReviews'

export default function BookJournal({ token }: { token?: string }) {
  const [state, setState] = useState<{ reviews: BookReview[]; loading: boolean; error: string }>({
    reviews: [], loading: Boolean(token), error: '',
  })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    void loadBookReviews(token, controller.signal).then((reviews) => {
      if (!controller.signal.aborted) setState({ reviews, loading: false, error: '' })
    }).catch((cause) => {
      if (!controller.signal.aborted) setState({ reviews: [], loading: false,
        error: cause instanceof Error ? cause.message : 'Could not load your journal.' })
    })
    return () => controller.abort()
  }, [token, attempt])
  return <section className="library-card profile-panel" aria-labelledby="library-journal">
    <header className="profile-section-heading">
      <h2 id="library-journal">My Journal</h2>
      <span className="profile-kicker">{state.reviews.length} {state.reviews.length === 1 ? 'entry' : 'entries'}</span>
    </header>
    <div className="profile-list">
      {state.loading && <p role="status">Loading your journal…</p>}
      {state.error && <div role="alert"><p>{state.error}</p><button type="button" className="library-outline" onClick={() => {
        setState({ reviews: [], loading: true, error: '' }); setAttempt((value) => value + 1)
      }}>Retry</button></div>}
      {!state.loading && !state.error && state.reviews.length === 0 && <p>Your book reviews will appear here after you finish a book.</p>}
      {state.reviews.map((entry) => <article className="profile-list-item" key={entry.id}>
        <header><h3>{entry.book_title}</h3>
          {entry.rating && <span className="profile-kicker" aria-label={`${entry.rating} out of 5 stars`}>{'★'.repeat(entry.rating)}{'☆'.repeat(5 - entry.rating)}</span>}
        </header>
        {entry.author && <p className="profile-kicker">{entry.author}</p>}
        <p>{entry.content}</p>
      </article>)}
    </div>
  </section>
}
