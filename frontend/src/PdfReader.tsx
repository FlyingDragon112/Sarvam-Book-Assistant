import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import DemoReader, { type Highlight, type HighlightColor } from './DemoReader'
import { apiRequest, type CloudBook, type CloudHighlight, type CloudNote, type CloudWord, type ParsedPage, type ReaderState, type TextAnchor, type WindowResult } from './apiClient'
import { cloudBookToBook, dayKey, storageDayKey, type Book } from './libraryStore'
import { saveReadingSession } from './readingSessions'
import type { ReaderBlock } from './readerPagination'
import { saveBookReview } from './bookReviews'

type Props = { book: Book; token: string; onBack: () => void; onBookChanged: (book: Book) => void }
const readAhead = Math.max(1, Math.min(20, Math.floor(Number(import.meta.env.VITE_READ_AHEAD) || 3)))
const initialPages = Math.max(1, Math.min(20, Math.floor(Number(import.meta.env.VITE_INITIAL_PAGES) || 5)))

function contentBlocks(pages: ParsedPage[]): ReaderBlock[] {
  let offset = 0
  return pages.flatMap((page) => {
    const raw = page.page_content?.blocks ?? []
    const blocks = raw.length ? raw : [{ block_id: `p${page.page_num_pdf}-empty`, text: `No readable text was found on PDF page ${page.page_num_pdf}.`, layout_tag: 'paragraph' }]
    return blocks.map((block, index) => {
      const result = { id: page.page_num_pdf * 100000 + index, anchorId: block.block_id,
        sourcePage: page.page_num_pdf, text: block.text, start: offset, layoutTag: block.layout_tag,
        heading: ['headline', 'chapter-title', 'section-title', 'sub-headline'].includes(block.layout_tag ?? '') }
      offset += block.text.length + 1
      return result
    })
  })
}

export default function PdfReader({ book, token, onBack, onBookChanged }: Props) {
  const [initial, setInitial] = useState<ReaderState | null>(null)
  const [cache, setCache] = useState<Map<number, ParsedPage>>(new Map())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [initialError, setInitialError] = useState('')
  const [openAttempt, setOpenAttempt] = useState(0)
  const mounted = useRef(false)
  const abort = useRef(new AbortController())
  const cacheRef = useRef(new Map<number, ParsedPage>())
  const active = useRef<AbortSignal | null>(null)
  const pending = useRef<number | undefined>(undefined)
  const lastWindow = useRef<number | null>(null)
  const total = useRef(book.pageCount)
  const progress = useRef<{ page: number; anchor: TextAnchor } | null>(null)
  const pendingTextSize = useRef<number | undefined>(undefined)
  const progressKey = useRef('')
  const progressTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const notifyBook = useRef(onBookChanged)
  const readingDays = useRef(book.readingDays)
  useEffect(() => { readingDays.current = book.readingDays }, [book.readingDays])
  useEffect(() => { notifyBook.current = onBookChanged }, [onBookChanged])

  const merge = useCallback((rows: ParsedPage[]) => {
    for (const row of rows) cacheRef.current.set(row.page_num_pdf, row)
    if (mounted.current) setCache(new Map(cacheRef.current))
  }, [])

  const ensureWindow = useCallback(function run(current: number | null, retry = false) {
    if (!mounted.current) return
    if (active.current && !active.current.aborted) {
      if (current !== null) pending.current = Math.max(pending.current ?? 0, current)
      return
    }
    const first = current ?? 1
    const last = Math.min(total.current, current === null ? initialPages : current + readAhead)
    if (!retry && Array.from({ length: last - first + 1 }, (_, index) => first + index)
      .every((number) => cacheRef.current.get(number)?.status === 'completed')) return
    const signal = abort.current.signal
    active.current = signal
    lastWindow.current = current
    setBusy(true)
    setError('')
    void (async () => {
      try {
        let retryFailed = retry
        while (mounted.current && !signal.aborted) {
          const result = await apiRequest<WindowResult>(`/books/${book.id}/load`, token, {
            method: 'POST', signal,
            body: JSON.stringify({ current_page: current, n: current === null ? initialPages : readAhead, retry_failed: retryFailed }),
          })
          retryFailed = false
          if (!mounted.current || signal.aborted) return
          merge(result.pages)
          const failed = result.pages.find((row) => row.status === 'failed')
          if (failed) throw new Error(failed.error || `PDF page ${failed.page_num_pdf} could not be processed.`)
          if (result.ready) break
          await new Promise((resolve) => setTimeout(resolve, 2000))
        }
      } catch (cause) {
        if (mounted.current && !signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load PDF pages.')
      } finally {
        if (active.current === signal) {
          active.current = null
          if (mounted.current && !signal.aborted) {
            setBusy(false)
            const queued = pending.current
            pending.current = undefined
            if (queued !== undefined && queued !== current) run(queued)
          }
        }
      }
    })()
  }, [book.id, token, merge])

  useEffect(() => {
    mounted.current = true
    const controller = new AbortController()
    abort.current = controller
    void apiRequest<ReaderState>(`/books/${book.id}/reader`, token, { signal: controller.signal }).then((state) => {
      if (controller.signal.aborted) return
      total.current = state.book.total_pdf_pages
      merge(state.pages)
      setInitial(state)
      ensureWindow(state.book.last_source_page > 1 ? state.book.last_source_page : null)
    }).catch((cause) => {
      if (!controller.signal.aborted) setInitialError(cause instanceof Error ? cause.message : 'Could not open this book.')
    })
    return () => { mounted.current = false; controller.abort() }
  }, [book.id, token, merge, ensureWindow, openAttempt])

  const persistProgress = useCallback(() => {
    const point = progress.current
    const size = pendingTextSize.current
    if (!point && size === undefined) return
    progress.current = null
    pendingTextSize.current = undefined
    if (mounted.current) setError('')
    saveQueue.current = saveQueue.current.catch(() => {}).then(async () => {
      const row = await apiRequest<CloudBook>(`/books/${book.id}`, token, { method: 'PATCH', keepalive: true,
        body: JSON.stringify({ ...(point ? { last_source_page: point.page, last_text_anchor: point.anchor,
          reading_days: [...new Set([...readingDays.current, dayKey(new Date())])].map(storageDayKey) } : {}),
          ...(size !== undefined ? { text_size: size } : {}) }) })
      notifyBook.current(cloudBookToBook(row, book.owner))
    }).catch((cause) => {
      progress.current ??= point
      pendingTextSize.current ??= size
      progressKey.current = ''
      if (mounted.current) setError(cause instanceof Error ? cause.message : 'Could not save reading position.')
    })
  }, [book.id, book.owner, token])

  useEffect(() => {
    const flush = () => { clearTimeout(progressTimer.current); persistProgress() }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [persistProgress])

  const reportRead = async (source: number, anchor?: TextAnchor, visibleEnd?: number, userAdvanced = false) => {
    if (anchor) {
      const key = `${dayKey(new Date())}:${source}:${anchor.block_id}:${anchor.offset}:${JSON.stringify(anchor.read_until)}`
      if (key !== progressKey.current) {
        progressKey.current = key
        progress.current = { page: source, anchor }
        clearTimeout(progressTimer.current)
        progressTimer.current = setTimeout(persistProgress, 400)
      }
    }
    const frontier = visibleEnd ?? source
    if (userAdvanced && frontier > 1) ensureWindow(frontier)
  }

  const contiguous = useMemo(() => {
    const rows: ParsedPage[] = []
    for (let number = 1; number <= book.pageCount; number++) {
      const row = cache.get(number)
      if (row?.status !== 'completed') break
      rows.push(row)
    }
    return rows
  }, [cache, book.pageCount])
  const blocks = useMemo(() => contentBlocks(contiguous), [contiguous])
  const savedHighlights = useMemo<Highlight[]>(() => initial?.highlights.map((item) => {
    const color: HighlightColor = item.color === 'green' || item.color === 'purple' || item.color === 'red' ? item.color : 'yellow'
    return {
      id: item.id, page: item.source_page, anchorId: item.text_anchor.block_id, text: item.selected_text,
      start: item.text_anchor.start, end: item.text_anchor.end, color,
    }
  }) ?? [], [initial])

  if (!initial || blocks.length === 0) return <section className="pdf-opening">
    <button className="demo-pill" onClick={onBack}>← Library</button>
    <h1>{book.title}</h1>
    <p role="status">{initialError || error || 'Saving and preparing your first pages…'}</p>
    {(initialError || error) && <button className="demo-primary" onClick={() => {
      if (initialError) { setInitialError(''); setOpenAttempt((attempt) => attempt + 1) }
      else ensureWindow(lastWindow.current, true)
    }}>Retry</button>}
  </section>

  const readerBook = { ...book, page: initial.book.last_source_page, lastAnchor: initial.book.last_text_anchor,
    textSize: initial.book.text_size ?? initial.book.last_text_anchor?.font_size ?? book.textSize ?? 19 }
  return <DemoReader book={readerBook} token={token} blocks={blocks} onBack={onBack} onRead={reportRead}
    onSaveReview={async (review) => { await saveBookReview(book.id, token, review) }}
    onFinishBook={async () => {
      clearTimeout(progressTimer.current)
      persistProgress()
      await saveQueue.current
      const row = await apiRequest<CloudBook>(`/books/${book.id}`, token, {
        method: 'PATCH', body: JSON.stringify({ status: 'finished' }),
      })
      notifyBook.current(cloudBookToBook(row, book.owner))
    }}
    onSaveReadingSession={(session) => saveReadingSession(token, session)}
    initialNotes={initial.notes.map((note) => ({ id: note.id, page: note.source_page, text: note.content, createdAt: note.created_at }))}
    initialHighlights={savedHighlights} initialWords={initial.words.map((item) => ({
      id: item.id, word: item.word, meaning: item.meaning, page: item.source_page ?? readerBook.page,
      translations: {},
    }))}
    onCreateWord={async (meaning, request) => {
      const row = await apiRequest<CloudWord>(`/books/${book.id}/words`, token, {
        method: 'POST',
        body: JSON.stringify({ source_page: request.page, word: meaning.word, meaning: meaning.meaning, context: request.context?.slice(0, 20000) }),
      })
      return { ...meaning, id: row.id, word: row.word, meaning: row.meaning, page: row.source_page }
    }}
    onDeleteWord={(id) => apiRequest<void>(`/words/${id}`, token, { method: 'DELETE' })}
    hasMore={contiguous.length < book.pageCount} loadingMessage={busy ? 'Loading and saving more PDF pages…' : undefined}
    loadingError={error} onRetry={() => { persistProgress(); ensureWindow(lastWindow.current, true) }}
    onLoadMore={() => ensureWindow(Math.min(book.pageCount, contiguous.length + 1))}
    onTextSizeChange={(size) => {
      pendingTextSize.current = size
      clearTimeout(progressTimer.current)
      progressTimer.current = setTimeout(persistProgress, 400)
    }}
    onSaveNote={async () => { throw new Error('Use the note API to save this note.') }}
    onCreateNote={async (page, text) => {
      const note = await apiRequest<CloudNote>(`/books/${book.id}/notes`, token, { method: 'POST', body: JSON.stringify({ source_page: page, content: text }) })
      return { id: note.id, page: note.source_page, text: note.content, createdAt: note.created_at }
    }}
    onDeleteNote={(id) => apiRequest<void>(`/notes/${id}`, token, { method: 'DELETE' })}
    onCreateHighlight={async (highlight, anchorId) => {
      const row = await apiRequest<CloudHighlight>(`/books/${book.id}/highlights`, token, { method: 'POST', body: JSON.stringify({
        source_page: highlight.page, selected_text: highlight.text, color: highlight.color,
        text_anchor: { block_id: anchorId, start: highlight.start, end: highlight.end },
      }) })
      return row.id
    }}
    onDeleteHighlight={(id) => apiRequest<void>(`/highlights/${id}`, token, { method: 'DELETE' })} />
}
