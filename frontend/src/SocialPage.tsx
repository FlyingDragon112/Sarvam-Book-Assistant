import { useEffect, useRef, useState } from 'react'
import { apiRequest } from './apiClient'
import { loadReadingList, type ReadingListEntry } from './readingList'
import MisoSprite from './MisoSprite'
import './SocialPage.css'

type SocialReview = {
  id: string; book_title: string; author: string; rating: number; content: string; is_demo: boolean
  profile: { name: string; username: string } | null
}
const bookKey = (book: { book_title: string; author: string }) => JSON.stringify([book.book_title, book.author])

function ReviewDetails({ review, saved, token, onAdded, onClose }: {
  review: SocialReview; saved: boolean; token?: string; onAdded: (entry: ReadingListEntry) => void; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  async function addBook() {
    if (adding || saved) return
    if (!token) { setError('Sign in to save books to Read Next.'); return }
    setAdding(true)
    setError('')
    try {
      const entry = await apiRequest<ReadingListEntry>(`/social/reviews/${review.id}/reading-list`, token, { method: 'POST' })
      onAdded(entry)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add this book. Please try again.')
    } finally { setAdding(false) }
  }
  return <dialog ref={dialog} className="social-review-dialog" aria-labelledby="social-review-title"
    onCancel={(event) => { event.preventDefault(); if (!adding) onClose() }}>
    <div className="social-detail-heading">
      <p className="social-kicker">BOOK REVIEW</p>
      <button type="button" className="social-close" aria-label="Close review details" disabled={adding} onClick={onClose}>×</button>
    </div>
    <h2 id="social-review-title">{review.book_title}</h2>
    <dl className="social-detail-meta">
      <div><dt>User Name</dt><dd>{review.profile?.name ?? 'Reader'}</dd></div>
      <div><dt>Rating</dt><dd className="social-rating">{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)} <span>{review.rating}/5</span></dd></div>
      <div><dt>Author Name</dt><dd>{review.author}</dd></div>
    </dl>
    <h3>Their review</h3>
    <p className="social-full-review">{review.content}</p>
    {error && <p className="feedback feedback-error" role="alert">{error}</p>}
    <div className="social-detail-actions">
      <button type="button" className="social-primary" disabled={adding || saved} onClick={() => void addBook()}>
        {saved ? '✓ Added to Read Next' : adding ? 'Adding…' : '+ Add Book to Read Next'}
      </button>
      {saved && <p role="status">Saved. Find it in Library → Read Next.</p>}
    </div>
  </dialog>
}

export default function SocialPage({ token }: { token?: string }) {
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('rating')
  useEffect(() => {
    const timeout = window.setTimeout(() => setSearch(draft.trim()), 300)
    return () => window.clearTimeout(timeout)
  }, [draft])
  return <section className="social-page" aria-label="Social reviews">
    <div className="social-search-controls">
      <label className="social-search-field social-icon-field" aria-label="Search reviews">
        <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
        <input type="search" aria-label="Search reviews by book title or author" placeholder="Search by book title or author…" maxLength={200} value={draft} onChange={(event) => setDraft(event.target.value)} />
      </label>
      <label className="social-icon-field" aria-label="Sort reviews">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 6h16M4 12h11M4 18h6" /></svg>
        <select aria-label="Sort reviews" value={sort} onChange={(event) => setSort(event.target.value)}>
        <option value="rating">Rating: High to Low</option>
        <option value="rating-asc">Rating: Low to High</option>
        <option value="a-z">Book title: A to Z</option>
        <option value="z-a">Book title: Z to A</option>
      </select></label>
    </div>
    <SocialReviewFeed key={`${token}:${search}:${sort}`} token={token} search={search} sort={sort} />
    <aside className="social-companion" aria-label="Your reading companion">
      <MisoSprite pose="librarian" size={96} />
    </aside>
  </section>
}

function SocialReviewFeed({ token, search, sort }: { token?: string; search: string; sort: string }) {
  const [reviews, setReviews] = useState<SocialReview[]>([])
  const [saved, setSaved] = useState<ReadingListEntry[]>([])
  const [selected, setSelected] = useState<SocialReview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savedError, setSavedError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [moreBusy, setMoreBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  const query = new URLSearchParams({ search, sort }).toString()
  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    request.current = controller
    void apiRequest<SocialReview[]>(`/social/reviews?limit=20&offset=0&${query}`, token, { signal: controller.signal }).then((rows) => {
      if (!controller.signal.aborted) { setReviews(rows); setHasMore(rows.length === 20); setError('') }
    }).catch((cause) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load reviews.')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    void loadReadingList(token, controller.signal).then((rows) => {
      if (!controller.signal.aborted) {
        setSaved((previous) => [...new Map([...rows, ...previous].map((entry) => [entry.id, entry])).values()])
        setSavedError('')
      }
    }).catch(() => {
      if (!controller.signal.aborted) setSavedError('Read Next could not be loaded. You can still browse reviews.')
    })
    return () => controller.abort()
  }, [token, attempt, query])
  async function loadMore() {
    if (!token || moreBusy) return
    setMoreBusy(true)
    setError('')
    try {
      const signal = request.current?.signal
      const rows = await apiRequest<SocialReview[]>(`/social/reviews?limit=20&offset=${reviews.length}&${query}`, token, { signal })
      if (signal?.aborted) return
      setReviews((previous) => [...previous, ...rows])
      setHasMore(rows.length === 20)
    } catch (cause) { if (!request.current?.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load more reviews.') }
    finally { setMoreBusy(false) }
  }
  return <div className="social-feed">
    {!token ? <p>Sign in to browse reader reviews.</p> : <>
      {loading && <p role="status">Loading reviews…</p>}
      {savedError && <p role="status">{savedError}</p>}
      {error && <div role="alert"><p>{error}</p><button className="social-secondary" type="button" onClick={() => {
        setLoading(true); setError(''); setAttempt((value) => value + 1)
      }}>Retry</button></div>}
      {!loading && !error && reviews.length === 0 && <p>{search ? `No reviews found for “${search}”. Try another book title or author.` : 'No reviews yet. Check back soon.'}</p>}
      <div className="social-review-grid">
        {reviews.map((review) => <button className="library-card social-review-card" type="button" key={review.id} onClick={() => setSelected(review)}>
          <span className="social-card-user"><span className="social-user-avatar" aria-hidden="true">{Array.from(review.profile?.name ?? 'R')[0]}</span>
            <span><strong>{review.profile?.name ?? 'Reader'}</strong><small>@{review.profile?.username ?? 'reader'}</small></span>
          </span>
          <div className="social-card-book-heading">
            <h2>{review.book_title}</h2>
            <span className="social-card-rating" aria-label={`${review.rating} out of 5 stars`}><span aria-hidden="true">★</span><strong>{review.rating}<small>/5</small></strong></span>
          </div>
          <p className="social-card-author">{review.author}</p>
          <span className="social-card-link">Read review →</span>
        </button>)}
      </div>
      {hasMore && <button type="button" className="social-secondary" disabled={moreBusy} onClick={() => void loadMore()}>{moreBusy ? 'Loading…' : 'Load more reviews'}</button>}
    </>}
    {selected && <ReviewDetails key={selected.id} review={selected} token={token}
      saved={saved.some((entry) => bookKey(entry) === bookKey(selected))} onClose={() => setSelected(null)}
      onAdded={(entry) => setSaved((previous) => [...previous.filter((row) => row.id !== entry.id), entry])} />}
  </div>
}

export function ReadingListPage({ token, onLibrary }: { token?: string; onLibrary: () => void }) {
  const [entries, setEntries] = useState<ReadingListEntry[]>([])
  const [loading, setLoading] = useState(Boolean(token))
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [removing, setRemoving] = useState<string | null>(null)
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
  async function remove(id: string) {
    if (!token || removing) return
    setRemoving(id); setError('')
    try {
      await apiRequest<void>(`/reading-list/${id}`, token, { method: 'DELETE' })
      setEntries((previous) => previous.filter((entry) => entry.id !== id))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not remove this book.') }
    finally { setRemoving(null) }
  }
  return <section className="social-page" aria-labelledby="reading-list-title">
    <header className="social-page-heading"><div><h1 id="reading-list-title">Read Next</h1><p>Books you want to read. Upload your own PDF in Library when you’re ready.</p></div>
      <button type="button" className="social-secondary" onClick={onLibrary}>← Library</button></header>
    {!token && <p>Sign in to save Read Next.</p>}
    {loading && <p role="status">Loading Read Next…</p>}
    {error && <div role="alert"><p>{error}</p><button type="button" className="social-secondary" onClick={() => {
      setLoading(true); setError(''); setAttempt((value) => value + 1)
    }}>Retry</button></div>}
    {token && !loading && !error && entries.length === 0 && <p>Read Next is empty. Explore Social to find a book.</p>}
    <div className="social-review-grid">{entries.map((entry) => <article className="library-card social-reading-card" key={entry.id}>
      <h2>{entry.book_title}</h2><p>{entry.author}</p>
      <button type="button" className="social-secondary" aria-label={`Remove ${entry.book_title} from Read Next`} disabled={Boolean(removing)} onClick={() => void remove(entry.id)}>{removing === entry.id ? 'Removing…' : 'Remove'}</button>
    </article>)}</div>
  </section>
}
