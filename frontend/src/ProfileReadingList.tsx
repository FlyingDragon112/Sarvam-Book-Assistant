import { useEffect, useState } from 'react'
import { loadReadingList, type ReadingListEntry } from './readingList'

export default function ProfileReadingList({ token, onOpen }: { token?: string; onOpen: () => void }) {
  const [entries, setEntries] = useState<ReadingListEntry[]>([])
  const [loading, setLoading] = useState(Boolean(token))
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    void loadReadingList(token, controller.signal).then((rows) => {
      if (!controller.signal.aborted) setEntries(rows)
    }).catch((cause) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load Read Next.')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [token, attempt])
  return <section className="library-card profile-panel" aria-labelledby="profile-picks">
    <header className="profile-section-heading">
      <h2 id="profile-picks">Read Next</h2>
    </header>
    <div className="profile-list">
      {loading && <p role="status">Loading Read Next…</p>}
      {error && <div role="alert"><p>{error}</p><button type="button" className="library-outline" onClick={() => {
        setLoading(true); setError(''); setAttempt((value) => value + 1)
      }}>Retry</button></div>}
      {!loading && !error && entries.length === 0 && <p>Add books from Social to Read Next. They’ll appear here.</p>}
      {entries.slice(0, 2).map((book, index) => <article className="profile-list-item profile-pick" key={book.id}>
        <span className={`profile-pick-cover profile-pick-cover-${index % 2}`} aria-hidden="true" />
        <div><h3>{book.book_title}</h3><p>{book.author}</p></div>
      </article>)}
      {entries.length > 2 && <button type="button" className="library-outline" onClick={onOpen}>View all {entries.length} books</button>}
    </div>
  </section>
}
