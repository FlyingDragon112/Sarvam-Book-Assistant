import { useEffect, useRef, useState, type DragEvent } from 'react'
import Brand from './Brand'
import DeleteBookDialog from './DeleteBookDialog'
import DemoReader from './DemoReader'
import PdfReader from './PdfReader'
import ProfilePage from './ProfilePage'
import BookJournal from './BookJournal'
import ProfileReadingList from './ProfileReadingList'
import SocialPage, { ReadingListPage } from './SocialPage'
import ReadingPetProvider from './ReadingPetProvider'
import LibraryMiso from './LibraryMiso'
import sampleBooks from './sampleBooks.json'
import { currentReadingStreak, loadCloudReadingSessions, mergeBookActivity, mergeReadingSessions, readReadingSessions, type ReadingSession } from './readingSessions'
import { readProfilePreferences, saveProfilePreferences, type ProfilePreferences } from './profileData'
import { apiRequest, type CloudBook } from './apiClient'
import { cloudBookToBook, dayKey, loadBooks, offsetDay, updateBook, type Book } from './libraryStore'
import './Library.css'

const starterSteps = [
  { title: 'Upload your book', description: 'Drop in any PDF from your device', color: 'coral' },
  { title: 'Read or listen', description: 'Open the PDF and pick up where you left off', color: 'yellow' },
  { title: 'Talk about it and remember', description: 'Save page notes and listen to them later', color: 'lavender' },
]

const coverColors = ['teal', 'coral', 'yellow', 'lavender']
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function bookColor(book: Book) {
  return sampleBooks.find(({ id }) => id === book.sampleId)?.color
    ?? coverColors[book.id.charCodeAt(0) % coverColors.length]
}

function BookCover({ color }: { color: string }) {
  return (
    <span className={`library-cover library-cover-${color}`} aria-hidden="true">
      <span className="cover-dot" />
      <span className="cover-lines" />
    </span>
  )
}

function LibraryBookCard({ title, color, status, detail, subtitle, onClick, disabled, onDelete, deleting, deleteDisabled }: {
  title: string
  color: string
  status: string
  detail?: string
  subtitle?: string
  onClick: () => void
  disabled?: boolean
  onDelete?: () => void
  deleting?: boolean
  deleteDisabled?: boolean
}) {
  return (
    <li className="library-book-item">
      <button className="library-card book-card" type="button" onClick={onClick} disabled={disabled}>
        <BookCover color={color} />
        <h3>{title}</h3>
        {subtitle && <span className="book-card-meta">{subtitle}</span>}
        <span className="book-card-meta">
          <span>{status}</span>
          {detail && <span>{detail}</span>}
        </span>
      </button>
      {onDelete && <button type="button" className="library-delete-book" aria-label={`Delete ${title}`}
        title="Delete book" disabled={deleteDisabled} onClick={onDelete}>{deleting ? '…' : '×'}</button>}
    </li>
  )
}

function ReadingStats({ books }: { books: Book[] }) {
  const days = new Set(books.flatMap((book) => book.readingDays))
  const today = new Date()
  const readToday = days.has(dayKey(today))
  const monday = offsetDay(today, -((today.getDay() + 6) % 7))
  const finished = books.filter((book) => book.finished).length
  const streak = currentReadingStreak(days, today)

  return (
    <section className="library-card streak-card" aria-label="Reading activity">
      <div className="streak-heading">
        <span className="streak-icon" aria-hidden="true">✦</span>
        <div>
          <h2>{streak === 1 ? '1 day streak' : `${streak} day streak`}</h2>
          <p>{readToday ? 'You read today!' : 'Open a book to read today'}</p>
        </div>
      </div>
      <ul className="streak-days" aria-label="Reading activity this week">
        {weekdays.map((label, index) => {
          const read = days.has(dayKey(offsetDay(monday, index)))
          return (
            <li key={label} aria-label={`${label}: ${read ? 'Read' : 'No reading recorded'}`}>
              <span className={read ? 'day-read' : ''} aria-hidden="true">{read ? '✓' : ''}</span>
              <span aria-hidden="true">{label[0]}</span>
            </li>
          )
        })}
      </ul>
      <p className="finished-count">{finished} {finished === 1 ? 'book' : 'books'} finished</p>
    </section>
  )
}

type LibraryProps = {
  owner: string
  name: string
  email?: string
  accessToken?: string
  profilePreview?: boolean
  onSignOut?: () => Promise<void>
}

export default function Library(props: LibraryProps) {
  return <ReadingPetProvider key={props.owner} owner={props.owner}>
    <LibraryContent {...props} />
  </ReadingPetProvider>
}

function LibraryContent({ owner, name, email, accessToken, profilePreview = false, onSignOut }: LibraryProps) {
  const [books, setBooks] = useState<Book[]>([])
  const [cloudSessions, setCloudSessions] = useState<ReadingSession[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [deletingBookId, setDeletingBookId] = useState<string | null>(null)
  const [bookToDelete, setBookToDelete] = useState<Book | null>(null)
  const deleteBusy = useRef(false)
  const [dragOver, setDragOver] = useState(false)
  const [error, setError] = useState('')
  const [shelf, setShelf] = useState<{ personal: 'reading' | 'finished'; samples: boolean }>({ personal: 'reading', samples: false })
  const [openingSample, setOpeningSample] = useState<string | null>(null)
  const [activeBookId, setActiveBookId] = useState<string | null>(null)
  const [section, setSection] = useState<'library' | 'social' | 'profile' | 'reading-list'>(profilePreview ? 'profile' : 'library')
  const [misoWaved, setMisoWaved] = useState(false)
  const [profilePreferences, setProfilePreferences] = useState(() => readProfilePreferences(owner))
  const profileName = profilePreferences.name || name || (profilePreview ? 'Aarav Mehta' : '')
  const profileEmail = email || (profilePreview ? 'aarav.mehta@example.com' : undefined)
  const fileInput = useRef<HTMLInputElement>(null)
  const uploadBusy = useRef(false)
  const sampleBusy = useRef(false)
  const activeBook = books.find(({ id }) => id === activeBookId)
  const firstName = profileName.trim().split(/\s+/u)[0]
  const recent = books.filter((book) => !book.finished && book.lastReadAt !== null)
    .sort((a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0))[0]
  const today = dayKey(new Date())
  const readToday = books.some((book) => book.readingDays.includes(today))
  const waitingBook = recent ?? books.find((book) => !book.finished)
  const librarian = <LibraryMiso books={books} currentBook={waitingBook} readToday={readToday}
    waved={misoWaved} onWave={setMisoWaved} onOpenBook={openBook} />
  const filteredBooks = books.filter((book) => book.finished === (shelf.personal === 'finished'))
    .sort((a, b) => b.addedAt - a.addedAt)
  const recap = recent ? Object.values(recent.notes).join(' ') : ''

  useEffect(() => {
    let cancelled = false
    async function fetchLibrary() {
      if (!accessToken) return loadBooks(owner)
      const rows: CloudBook[] = []
      while (true) {
        const batch = await apiRequest<CloudBook[]>(`/books?limit=100&offset=${rows.length}`, accessToken)
        rows.push(...batch)
        if (batch.length < 100) return rows.map((row) => cloudBookToBook(row, owner))
      }
    }
    const activity = accessToken ? loadCloudReadingSessions(accessToken).catch(() => {
      if (!cancelled) setError('Your reading history could not be loaded. Refresh to retry.')
      return []
    }) : Promise.resolve([])
    void Promise.all([fetchLibrary(), activity]).then(([saved, sessions]) => {
      if (!cancelled) {
        setCloudSessions(sessions)
        setBooks(mergeBookActivity(saved, mergeReadingSessions(sessions, readReadingSessions(owner))))
      }
    }).catch((cause) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : 'Couldn’t load your library.')
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [owner, accessToken])

  async function importFiles(files: File[]) {
    if (!files.length || loading || uploadBusy.current || sampleBusy.current) return
    if (!accessToken) { setError('Sign in to upload and save a PDF.'); return }
    uploadBusy.current = true
    setUploading(true)
    setError('')
    let firstUploaded: string | undefined
    const failures: string[] = []
    for (const file of files) {
      if (!file.name.toLowerCase().endsWith('.pdf')) { failures.push(`${file.name} is not a PDF.`); continue }
      if (file.size > 25 * 1024 * 1024) { failures.push(`${file.name} exceeds the 25 MiB upload limit.`); continue }
      try {
        const body = new FormData()
        body.append('file', file)
        const row = await apiRequest<CloudBook>('/books/upload', accessToken, { method: 'POST', body })
        const book = cloudBookToBook(row, owner)
        setBooks((current) => [book, ...current])
        firstUploaded ??= book.id
      } catch (cause) { failures.push(cause instanceof Error ? cause.message : `Could not upload ${file.name}.`) }
    }
    uploadBusy.current = false
    setUploading(false)
    setError(failures.join(' '))
    if (firstUploaded) { setShelf({ personal: 'reading', samples: false }); setActiveBookId(firstUploaded) }
  }

  async function startSample(sampleId: string) {
    if (loading || sampleBusy.current || uploadBusy.current) return
    if (!accessToken) { setError('Sign in to start a sample and save your reading progress.'); return }
    const saved = books.find((book) => book.sampleId === sampleId)
    if (saved) { openBook(saved.id); return }

    sampleBusy.current = true
    setOpeningSample(sampleId)
    setError('')
    try {
      const row = await apiRequest<CloudBook>(`/books/samples/${sampleId}`, accessToken, { method: 'POST' })
      const book = cloudBookToBook(row, owner)
      setBooks((current) => current.some((item) => item.id === book.id) ? current : [book, ...current])
      setShelf({ personal: book.finished ? 'finished' : 'reading', samples: false })
      setActiveBookId(book.id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Couldn’t open this sample. Try again.')
    } finally {
      sampleBusy.current = false
      setOpeningSample(null)
    }
  }

  function dropFiles(event: DragEvent) {
    event.preventDefault()
    setDragOver(false)
    void importFiles(Array.from(event.dataTransfer.files))
  }

  async function changeBook(id: string, update: (book: Book) => Book) {
    setError('')
    try {
      const updated = await updateBook(id, update)
      setBooks((current) => current.map((book) => book.id === id ? { ...updated, file: book.file } : book))
    } catch {
      setError('Couldn’t save your reading activity. Please try again.')
    }
  }

  function recordPage(id: string, page: number) {
    return changeBook(id, (book) => {
      const now = new Date()
      const today = dayKey(now)
      return {
        ...book,
        page,
        lastReadAt: now.getTime(),
        readingDays: book.readingDays.includes(today) ? book.readingDays : [...book.readingDays, today],
      }
    })
  }

  function toggleRecap() {
    setError('Recap audio is not available yet.')
  }

  async function deleteBook(book: Book) {
    if (deleteBusy.current) return
    if (!book.isDemo && !accessToken) throw new Error('Sign in to delete a saved book.')
    deleteBusy.current = true
    setDeletingBookId(book.id)
    setError('')
    try {
      if (!book.isDemo) await apiRequest<void>(`/books/${book.id}`, accessToken!, { method: 'DELETE' })
      setBooks((current) => current.filter((item) => item.id !== book.id))
      setCloudSessions((current) => current.filter((session) => session.bookId !== book.id))
      setBookToDelete(null)
    } finally {
      deleteBusy.current = false
      setDeletingBookId(null)
    }
  }

  function openBook(id: string) {
    if (!books.find((book) => book.id === id)?.isDemo && !accessToken) {
      setError('Sign in to open your saved books.')
      return
    }
    setError('')
    setActiveBookId(id)
  }

  function showSection(next: typeof section) {
    setError('')
    setActiveBookId(null)
    setSection(next)
  }

  const uploadButton = (
    <button className="auth-button primary-button library-upload" type="button"
      disabled={loading || uploading || openingSample !== null} onClick={() => fileInput.current?.click()}>
      <span aria-hidden="true">↑</span> {uploading ? 'Uploading PDF…' : 'Upload PDF'}
    </button>
  )

  const bookShelf = (
    <section className="library-books" aria-labelledby="books-title">
      <div className="books-heading">
        <h2 id="books-title">My books <span className="books-count">{books.length}</span></h2>
        <div className="library-filters" role="group" aria-label="Filter my books">
          <button type="button" aria-pressed={!shelf.samples && shelf.personal === 'reading'}
            onClick={() => setShelf({ personal: 'reading', samples: false })}>Reading</button>
          <button type="button" aria-pressed={!shelf.samples && shelf.personal === 'finished'}
            onClick={() => setShelf({ personal: 'finished', samples: false })}>Finished</button>
          <button type="button" aria-pressed={shelf.samples}
            onClick={() => setShelf((current) => ({ ...current, samples: true }))}>Samples</button>
        </div>
      </div>
      <div className="library-books-layout">
        <div className="library-book-shelf">
          <div className={shelf.samples ? 'library-shelf-underlay' : undefined} inert={shelf.samples}>
            {filteredBooks.length ? (
              <ul className="books-grid">
                {filteredBooks.map((book) => {
                  const notes = Object.keys(book.notes).length
                  return <LibraryBookCard key={book.id} title={book.title} color={bookColor(book)}
                    onDelete={() => setBookToDelete(book)} deleting={deletingBookId === book.id}
                    deleteDisabled={deletingBookId !== null} disabled={deletingBookId !== null}
                    status={book.lastReadAt === null ? 'Ready to read' : `p. ${book.page}`}
                    subtitle={book.isDemo ? 'Demo · 3 sample pages' : undefined}
                    detail={book.isDemo ? `${notes} ${notes === 1 ? 'note' : 'notes'}` : 'Saved to library'}
                    onClick={() => openBook(book.id)} />
                })}
              </ul>
            ) : books.length === 0 && shelf.personal === 'reading' ? (
              <section className="library-guide" aria-labelledby="library-guide-title">
                <h2 id="library-guide-title">Explore our Sample books or upload your pdf to read</h2>
                <ol>
                  {starterSteps.map(({ title, description, color }, index) => (
                    <li className="library-card" key={title}>
                      <span className={`library-guide-number library-cover-${color}`} aria-hidden="true">{index + 1}</span>
                      <div><h3>{title}</h3><p>{description}</p></div>
                    </li>
                  ))}
                </ol>
              </section>
            ) : (
              <p className="library-card books-empty">{shelf.personal === 'finished' ? 'Finished books will appear here.' : 'Add another PDF to start reading.'}</p>
            )}
          </div>
          {shelf.samples && (
            <div className="library-shelf-samples">
              <ul className="books-grid library-sample-grid" aria-label="Sample books">
                {sampleBooks.map((sample) => {
                  const saved = books.find((book) => book.sampleId === sample.id)
                  const status = openingSample === sample.id ? 'Opening…' : saved ? 'Resume' : 'Start Reading'
                  const detail = saved?.lastReadAt ? `p. ${saved.page}` : sample.author
                  return <LibraryBookCard key={sample.id} title={sample.title} color={sample.color}
                    status={status} detail={detail} disabled={uploading || openingSample !== null}
                    onClick={() => void startSample(sample.id)} />
                })}
              </ul>
            </div>
          )}
        </div>
        {librarian}
      </div>
    </section>
  )

  if (activeBook?.isDemo) {
    return <DemoReader key={activeBook.id} book={activeBook} token={accessToken}
      onBack={() => setActiveBookId(null)}
      onFinishBook={() => changeBook(activeBook.id, (book) => ({ ...book, finished: true }))}
      onRead={(page) => recordPage(activeBook.id, page)}
      onTextSizeChange={(size) => { void changeBook(activeBook.id, (book) => ({ ...book, textSize: size })) }}
      onSaveNote={(page, text) => changeBook(activeBook.id, (book) => {
        const notes = { ...book.notes }
        if (text) notes[page] = text
        else delete notes[page]
        return { ...book, notes }
      })} />
  }

  if (activeBook && accessToken) {
    return <PdfReader key={activeBook.id} book={activeBook} token={accessToken}
      onBack={() => setActiveBookId(null)} onBookChanged={(saved) => setBooks((current) => current.map((item) =>
        item.id === saved.id ? { ...saved, readingDays: [...new Set([...item.readingDays, ...saved.readingDays])], notes: item.notes } : item))} />
  }

  return (
    <div className="library-shell">
      <header className="library-header">
        <div className="library-header-inner library-container">
          <Brand />
          <nav aria-label="Main navigation">
            <button type="button" aria-current={section === 'library' || section === 'reading-list' ? 'page' : undefined} onClick={() => showSection('library')}>Library</button>
            <button type="button" aria-current={section === 'social' ? 'page' : undefined} onClick={() => showSection('social')}>Social</button>
            <button type="button" aria-current={section === 'profile' ? 'page' : undefined} onClick={() => showSection('profile')}>Profile</button>
          </nav>
          <button className="library-avatar" type="button" aria-label="Open profile" onClick={() => showSection('profile')}>
            {Array.from(firstName)[0]?.toLocaleUpperCase() ?? 'P'}
          </button>
        </div>
      </header>

      <main className="library-container library-content">
        <input ref={fileInput} type="file" accept=".pdf,application/pdf" multiple hidden onChange={(event) => {
          void importFiles(Array.from(event.currentTarget.files ?? []))
          event.currentTarget.value = ''
        }} />
        {error && <p className="feedback feedback-error" role="alert">{error}</p>}

        {section === 'social' ? <SocialPage token={accessToken} />
        : section === 'reading-list' ? <ReadingListPage token={accessToken} onLibrary={() => showSection('library')} />
        : section === 'profile' ? (
          <ProfilePage owner={owner} name={profileName} email={profileEmail} books={books}
            sessions={cloudSessions}
            sample={profilePreview} weeklyDays={profilePreferences.weeklyDays}
            onSave={async (preferences: ProfilePreferences) => {
              await saveProfilePreferences(owner, preferences, accessToken)
              setProfilePreferences(preferences)
            }}
            onSignOut={onSignOut} />
        ) : loading ? (
          <p role="status">Loading your library…</p>
        ) : books.length === 0 ? (
          <section className="library-empty" aria-labelledby="empty-library-title">
            <h1 id="empty-library-title">{firstName ? `Welcome, ${firstName}!` : 'Welcome!'} Let’s add your first book.</h1>
            <div className={`library-card library-drop${dragOver ? ' library-drop-active' : ''}`}
              onDragOver={(event) => { event.preventDefault(); setDragOver(true) }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false)
              }}
              onDrop={dropFiles}>
              <h2>Drag and drop a PDF here</h2>
              {uploadButton}
              <p>PDF files only</p>
            </div>
            {bookShelf}
          </section>
        ) : (
          <>
            <div className="library-welcome">
              <h1>{firstName ? `Welcome back, ${firstName}` : 'Welcome back'}</h1>
              {uploadButton}
            </div>
            <div className="library-dashboard" aria-label="Your reading overview">
              {recent && (
                <section className="library-card continue-card" aria-label="Continue reading">
                  <BookCover color={bookColor(recent)} />
                  <div className="continue-details">
                    <div className="continue-meta">
                      <p>Continue reading</p>
                      <span>Page {recent.page} of {recent.pageCount}</span>
                    </div>
                    <h2>{recent.title}</h2>
                    <progress value={recent.page} max={recent.pageCount} aria-label="Reading progress" />
                    {recap && (
                      <div className="recap-strip">
                        <p>{recap}</p>
                        <button className="library-outline" type="button" onClick={toggleRecap}>
                          Listen to recap
                        </button>
                      </div>
                    )}
                    <button className="auth-button primary-button" type="button" onClick={() => openBook(recent.id)}>Resume →</button>
                  </div>
                </section>
              )}
              <ReadingStats books={books} />
            </div>
            {bookShelf}
          </>
        )}
        {section === 'library' && !loading && <div className="profile-bottom-grid library-reading-panels">
          <BookJournal key={books.map((book) => book.id).join(',')} token={accessToken} />
          <ProfileReadingList token={accessToken} onOpen={() => showSection('reading-list')} />
        </div>}
      </main>
      {bookToDelete && <DeleteBookDialog title={bookToDelete.title} onCancel={() => setBookToDelete(null)}
        onConfirm={() => deleteBook(bookToDelete)} />}
    </div>
  )
}
