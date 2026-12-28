import { useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { lineHeights, paginateReader, readerBlocks as demoBlocks, type ReaderBlock, type ReaderFragment, type ReaderPage, type LineSpacing } from './readerPagination'
import type { Book } from './libraryStore'
import type { ReadCursor, TextAnchor } from './apiClient'
import ReaderChat from './ReaderChat'
import { chapterAt, readerChapters } from './readerChapters'
import BookReviewDialog from './BookReviewDialog'
import type { BookReviewDraft } from './bookReviews'
import MisoNotebook from './MisoNotebook'
import { useReadingPet } from './petContext'
import { furthestReadCursor } from './readingProgress'
import ReaderNotesComposer from './ReaderNotesComposer'
import ReaderAudioBar, { type ReaderAudioController } from './ReaderAudioBar'
import { ReaderToolbar, ReadingTimerSummary } from './ReaderControls'
import type { ReadingSession } from './readingSessions'
import { useReadingTimer } from './useReadingTimer'
import { SavedWordsPanel, WordMeaningDialog } from './ReaderWords'
import { normalizeWord, surroundingSentence, readPreviewWords, savePreviewWords, type SavedWord, type WordLookupRequest, type WordMeaning } from './wordMeanings'
import './DemoReader.css'

type Props = {
  token?: string
  book: Book
  onBack: () => void
  onRead: (page: number, anchor?: TextAnchor, visibleEnd?: number, userAdvanced?: boolean) => Promise<void>
  onSaveNote: (page: number, text: string) => Promise<void>
  blocks?: ReaderBlock[]
  initialNotes?: ReaderNote[]
  initialHighlights?: Highlight[]
  initialWords?: SavedWord[]
  onCreateWord?: (meaning: WordMeaning, request: WordLookupRequest) => Promise<SavedWord>
  onDeleteWord?: (id: string) => Promise<void>
  onCreateNote?: (page: number, text: string) => Promise<ReaderNote>
  onDeleteNote?: (id: string) => Promise<void>
  onCreateHighlight?: (highlight: Highlight, anchorId: string) => Promise<string>
  onDeleteHighlight?: (id: string) => Promise<void>
  onLoadMore?: () => void
  hasMore?: boolean
  loadingMessage?: string
  loadingError?: string
  onRetry?: () => void
  onTextSizeChange?: (size: number) => void
  audio?: ReaderAudioController
  onSaveReadingSession?: (session: ReadingSession) => Promise<void>
  onFinishBook?: () => Promise<void>
  onSaveReview?: (review: BookReviewDraft) => Promise<void>
}
const highlightColors = ['green', 'yellow', 'purple', 'red'] as const
export type HighlightColor = (typeof highlightColors)[number]
export type Highlight = {
  id?: string
  page: number
  text: string
  blockId?: number
  anchorId?: string
  start: number
  end: number
  color: HighlightColor
}
export type ReaderNote = { id?: string; page: number; text: string; createdAt?: string }
type TextSelection = {
  text: string
  blockId: number
  start: number
  end: number
  sourcePage: number
  x: number
  y: number
  below: boolean
}

type Tab = 'Miso' | 'Notes' | 'Highlights' | 'Words'

const noteAge = new Intl.RelativeTimeFormat('en', { style: 'narrow' })
const noteDate = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

function noteTimestamp(value: string) {
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return null
  const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000))
  if (minutes === 0) return { label: 'Just now', title: noteDate.format(time) }
  if (minutes < 60) return { label: noteAge.format(-minutes, 'minute'), title: noteDate.format(time) }
  if (minutes < 1440) return { label: noteAge.format(-Math.floor(minutes / 60), 'hour'), title: noteDate.format(time) }
  return { label: noteAge.format(-Math.floor(minutes / 1440), 'day'), title: noteDate.format(time) }
}

export default function DemoReader({ book, onBack, onRead, onSaveNote, blocks = demoBlocks,
  initialNotes, initialHighlights, initialWords, onCreateWord, onDeleteWord, onCreateNote, onDeleteNote,
  onCreateHighlight, onDeleteHighlight, onLoadMore, hasMore = false, loadingMessage, loadingError, onRetry, onTextSizeChange, audio, onSaveReadingSession, onFinishBook, onSaveReview, token }: Props) {
  const { pet } = useReadingPet()
  const [anchor, setAnchor] = useState(() => {
    const saved = book.lastAnchor?.block_id ? blocks.find((block) => block.anchorId === book.lastAnchor?.block_id) : undefined
    const block = saved ?? blocks.find((item) => item.sourcePage >= book.page) ?? blocks[0]
    return { blockId: block?.id ?? 0, offset: saved ? book.lastAnchor?.offset ?? 0 : 0 }
  })
  const [pages, setPages] = useState<ReaderPage[]>([])
  const [tab, setTab] = useState<Tab>('Miso')
  const [misoReward, setMisoReward] = useState<{ tab: 'Notes' | 'Words' } | null>(null)
  useEffect(() => {
    if (!misoReward) return
    const timeout = window.setTimeout(() => setMisoReward(null), 2000)
    return () => window.clearTimeout(timeout)
  }, [misoReward])
  const [fontSize, setFontSize] = useState(() => book.textSize ?? 19)
  const [normalDark, setNormalDark] = useState(false)
  const [focusDark, setFocusDark] = useState(true)
  const [focus, setFocus] = useState(false)
  const [brightness, setBrightness] = useState(100)
  const [spacing, setSpacing] = useState<LineSpacing>('Normal')
  const dark = focus ? focusDark : normalDark
  const timer = useReadingTimer(book.id, book.owner, onSaveReadingSession)
  const [draft, setDraft] = useState('')
  const [noteSourcePage, setNoteSourcePage] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [selection, setSelection] = useState<TextSelection | null>(null)
  const [showNotebook, setShowNotebook] = useState(false)
  const [showAudio, setShowAudio] = useState(false)
  const [finishingBook, setFinishingBook] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [bookFinished, setBookFinished] = useState(book.finished)
  const viewport = useRef<HTMLDivElement>(null)
  const article = useRef<HTMLElement>(null)
  const paper = useRef<HTMLElement>(null)
  const selectionMenu = useRef<HTMLDivElement>(null)
  const noteInput = useRef<HTMLInputElement>(null)
  const speech = useRef<SpeechSynthesisUtterance | null>(null)
  const userMoved = useRef(false)
  const readFrontier = useRef<ReadCursor | undefined>(book.lastAnchor?.read_until)
  const [notes, setNotes] = useState<ReaderNote[]>(() => initialNotes ?? Object.entries(book.notes).map(([number, text]) => ({ page: Number(number), text })))
  const [highlights, setHighlights] = useState<Highlight[]>(initialHighlights ?? [])
  const [highlightFilter, setHighlightFilter] = useState<HighlightColor | 'all'>('all')
  const [savingHighlight, setSavingHighlight] = useState(false)
  const visibleHighlights = highlightFilter === 'all' ? highlights : highlights.filter(({ color }) => color === highlightFilter)
  const [words, setWords] = useState<SavedWord[]>(() => initialWords ?? readPreviewWords(book.id))
  const [wordRequest, setWordRequest] = useState<WordLookupRequest | null>(null)
  const exactPage = pages.findIndex((item) => item.fragments.some((fragment) => fragment.id === anchor.blockId
    && anchor.offset >= fragment.blockOffset && anchor.offset < fragment.blockOffset + fragment.text.length))
  const followingPage = pages.findIndex((item) => item.fragments.some((fragment) => fragment.id > anchor.blockId))
  const pageIndex = exactPage >= 0 ? exactPage : followingPage >= 0 ? followingPage : Math.max(0, pages.length - 1)
  const visiblePage = pages[pageIndex]
  const chapters = useMemo(() => readerChapters(blocks, book.title), [blocks, book.title])
  const currentChapter = chapterAt(chapters, visiblePage?.fragments[0])
  const atBookEnd = Boolean(visiblePage && !hasMore && pageIndex === pages.length - 1
    && visiblePage.fragments.at(-1)?.sourcePage === book.pageCount)
  const page = visiblePage?.fragments.find((fragment) => !fragment.heading)?.sourcePage ?? book.page
  const displayPage = pageIndex + 1
  const notePage = noteSourcePage ?? page
  const sourcePages = visiblePage?.fragments.filter((fragment) => !fragment.heading).map((fragment) => fragment.sourcePage) ?? []

  useEffect(() => {
    const surface = viewport.current
    if (!surface) return
    let cancelled = false
    let frame = 0
    function schedule() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (cancelled || !surface) return
        const { width, height } = surface.getBoundingClientRect()
        if (width > 0 && height > 0) setPages(paginateReader(width, height, fontSize, blocks, lineHeights[spacing]))
      })
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(surface)
    void document.fonts.ready.then(schedule)
    schedule()
    return () => { cancelled = true; observer.disconnect(); cancelAnimationFrame(frame) }
  }, [fontSize, blocks, spacing])

  const lastFragment = visiblePage?.fragments[visiblePage.fragments.length - 1]
  const currentReadEnd: ReadCursor | undefined = lastFragment?.anchorId ? {
    source_page: lastFragment.sourcePage, block_id: lastFragment.anchorId,
    offset: lastFragment.blockOffset + lastFragment.text.length,
  } : undefined
  const reportRead = useEffectEvent((fragment: ReaderFragment, visibleEnd: number, advanced: boolean) => {
    readFrontier.current = furthestReadCursor(readFrontier.current, currentReadEnd)
    return onRead(fragment.sourcePage, { block_id: fragment.anchorId ?? String(fragment.id),
      offset: fragment.blockOffset, read_until: readFrontier.current }, visibleEnd, advanced)
  })
  useEffect(() => {
    const first = visiblePage?.fragments.find((fragment) => !fragment.heading) ?? visiblePage?.fragments[0]
    const advanced = userMoved.current
    userMoved.current = false
    if (first && visiblePage) void reportRead(first, visiblePage.fragments[visiblePage.fragments.length - 1].sourcePage, advanced)
      .catch(() => setNotice('Could not save your reading position.'))
  }, [visiblePage])

  const refreshReadingDay = useEffectEvent(() => {
    if (document.hidden || !visiblePage) return
    const first = visiblePage.fragments.find((fragment) => !fragment.heading) ?? visiblePage.fragments[0]
    if (first) void reportRead(first, visiblePage.fragments[visiblePage.fragments.length - 1].sourcePage, false)
      .catch(() => setNotice('Could not save your reading activity.'))
  })
  useEffect(() => {
    const tick = () => refreshReadingDay()
    const interval = window.setInterval(tick, 60000)
    document.addEventListener('visibilitychange', tick)
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', tick) }
  }, [])

  const trackVisiblePages = useEffectEvent(() => timer.recordPages(sourcePages))
  useEffect(() => {
    trackVisiblePages()
  }, [visiblePage])

  function leaveReader() {
    timer.finish(false)
    onBack()
  }

  async function finishBook() {
    if (finishingBook || !atBookEnd || !onFinishBook) return
    setFinishingBook(true)
    try {
      if (!bookFinished) {
        await onFinishBook()
        setBookFinished(true)
        timer.finish(false)
        setShowAudio(false)
      }
      setReviewOpen(true)
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'Could not finish the book. Please try again.')
    } finally {
      setFinishingBook(false)
    }
  }

  function navigate(next: number) {
    userMoved.current = true
    const target = pages[next - 1]
    if (!target) {
      if (hasMore && next > pages.length && visiblePage) {
        const last = visiblePage.fragments[visiblePage.fragments.length - 1]
        setAnchor({ blockId: last.id, offset: last.blockOffset + last.text.length })
        onLoadMore?.()
      }
      return
    }
    setAnchor({ blockId: target.fragments[0].id, offset: target.fragments[0].blockOffset })
    setSelection(null)
    setNotice('')
  }

  function navigateSource(sourcePage: number) {
    const block = blocks.find((item) => item.sourcePage === sourcePage && !item.heading)
    if (block) { userMoved.current = true; setAnchor({ blockId: block.id, offset: 0 }); setSelection(null) }
  }

  function changeFontSize(size: number) {
    // Hold the first visible passage fixed while the new page boundaries are measured.
    if (visiblePage) setAnchor({ blockId: visiblePage.fragments[0].id, offset: visiblePage.fragments[0].blockOffset })
    setSelection(null)
    setFontSize(size)
    onTextSizeChange?.(size)
  }

  async function addNote(event: FormEvent) {
    event.preventDefault()
    if (await saveNote(draft.trim(), notePage)) {
      setDraft('')
      setNoteSourcePage(null)
    }
  }

  async function saveNote(text: string, sourcePage: number) {
    if (!text || saving) return false
    setSaving(true)
    try {
      if (onCreateNote) {
        const saved = await onCreateNote(sourcePage, text)
        setNotes((previous) => [...previous, saved])
      } else {
        const combined = [...notes.filter((note) => note.page === sourcePage).map((note) => note.text), text].join('\n\n')
        await onSaveNote(sourcePage, combined)
        setNotes((previous) => [...previous, { page: sourcePage, text, createdAt: new Date().toISOString() }])
      }
      setMisoReward({ tab: 'Notes' })
      setNotice(onCreateNote ? 'Note saved.' : 'Note added for this session.')
      return true
    } catch {
      setNotice('Could not save your note. Please try again.')
      return false
    } finally {
      setSaving(false)
    }
  }

  async function deleteNote(index: number) {
    if (saving) return
    const target = notes[index]
    if (!target) return
    setSaving(true)
    try {
      const remaining = notes.filter((_, item) => item !== index)
      if (onDeleteNote && target.id) await onDeleteNote(target.id)
      else await onSaveNote(target.page, remaining.filter((note) => note.page === target.page).map((note) => note.text).join('\n\n'))
      setNotes(remaining)
    } catch {
      setNotice('Could not delete your note. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  function captureSelection(clearInvalid = true) {
    const selected = window.getSelection()
    const surface = paper.current
    if (!surface || !selected?.rangeCount || selected.isCollapsed || !article.current?.contains(selected.anchorNode)
      || !article.current.contains(selected.focusNode)) {
      if (clearInvalid) setSelection(null)
      return
    }

    const range = selected.getRangeAt(0)
    const node = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer as Element : range.startContainer.parentElement
    const paragraph = node?.closest<HTMLElement>('[data-block-id]')
    const text = range.toString()
    if (!paragraph || !paragraph.contains(range.endContainer) || !text.trim()) {
      setSelection(null)
      return
    }

    const prefix = range.cloneRange()
    prefix.selectNodeContents(paragraph)
    prefix.setEnd(range.startContainer, range.startOffset)
    const blockId = Number(paragraph.dataset.blockId)
    const block = blocks.find((item) => item.id === blockId)
    if (!block) return
    const start = Number(paragraph.dataset.blockOffset) + prefix.toString().length
    const bounds = range.getBoundingClientRect()
    const area = surface.getBoundingClientRect()
    const below = bounds.top - area.top < 66

    setSelection({
      text, blockId, start, end: start + text.length, sourcePage: block.sourcePage,
      x: bounds.left + bounds.width / 2 - area.left,
      y: below ? bounds.bottom - area.top + 8 : bounds.top - area.top - 8,
      below,
    })
  }

  function dismissSelection() {
    setSelection(null)
    if (article.current?.contains(window.getSelection()?.anchorNode ?? null)) window.getSelection()?.removeAllRanges()
  }

  const captureTouchSelection = useEffectEvent(() => captureSelection(false))

  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) return
    let timer: ReturnType<typeof setTimeout>
    function scheduleSelection() {
      clearTimeout(timer)
      timer = setTimeout(() => captureTouchSelection(), 120)
    }
    document.addEventListener('selectionchange', scheduleSelection)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', scheduleSelection)
    }
  }, [])

  useEffect(() => {
    if (!selection) return
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !selectionMenu.current?.contains(event.target)) setSelection(null)
    }
    function dismissWithEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') dismissSelection()
    }
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('keydown', dismissWithEscape)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('keydown', dismissWithEscape)
    }
  }, [selection])

  useEffect(() => () => {
    if (speech.current) window.speechSynthesis.cancel()
  }, [])

  function requestMeaning(text: string, sourcePage: number, context?: string) {
    const word = normalizeWord(text)
    if (!context) {
      const block = blocks.find((item) => item.sourcePage === sourcePage && item.text.toLowerCase().includes(word))
      if (block) {
        const start = block.text.toLowerCase().indexOf(word)
        context = surroundingSentence(block.text, start, start + word.length)
      }
    }
    if (word) setWordRequest({ word, page: sourcePage, context })
  }

  function showMeaning() {
    if (!selection) return
    const block = blocks.find((block) => block.id === selection.blockId)
    const context = block ? surroundingSentence(block.text, selection.start, selection.end) : undefined
    requestMeaning(selection.text, selection.sourcePage, context)
    dismissSelection()
  }

  async function saveWord(meaning: WordMeaning, request: WordLookupRequest) {
    if (words.some(({ word }) => normalizeWord(word) === normalizeWord(meaning.word))) return
    if (onCreateWord) {
      const saved = await onCreateWord(meaning, request)
      setWords((current) => [...current, saved])
    } else {
      const next = [...words, { ...meaning, page: request.page }]
      if (book.isDemo) savePreviewWords(book.id, next)
      setWords(next)
    }
    setTab('Words')
    setShowNotebook(true)
    setMisoReward({ tab: 'Words' })
  }

  async function deleteWord(word: SavedWord) {
    if (word.id && onDeleteWord) await onDeleteWord(word.id)
    setWords((current) => {
      const next = current.filter((item) => word.id ? item.id !== word.id : item.word !== word.word)
      if (book.isDemo) savePreviewWords(book.id, next)
      return next
    })
  }

  function startSelectionNote() {
    if (!selection) return
    setNoteSourcePage(selection.sourcePage)
    setFocus(false)
    setTab('Notes')
    setShowNotebook(true)
    dismissSelection()
    requestAnimationFrame(() => noteInput.current?.focus())
  }

  function listenToSelection() {
    if (!selection) return
    speakText(selection.text.trim())
    dismissSelection()
  }

  function speakText(text: string, lang?: string) {
    if (!('speechSynthesis' in window)) {
      setNotice('Text-to-speech is unavailable in this browser.')
      return
    }
    if (speech.current) window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    if (lang) utterance.lang = lang
    speech.current = utterance
    utterance.onend = () => {
      if (speech.current === utterance) speech.current = null
    }
    utterance.onerror = (event) => {
      if (speech.current !== utterance) return
      speech.current = null
      if (event.error !== 'canceled' && event.error !== 'interrupted') setNotice('Could not play the selected text.')
    }
    window.speechSynthesis.speak(utterance)
  }

  async function saveHighlight(color: HighlightColor) {
    if (!selection || savingHighlight) return
    const { blockId, sourcePage, text, start, end } = selection
    const anchorId = blocks.find((block) => block.id === blockId)?.anchorId
    const duplicate = highlights.some((item) => (item.anchorId ? item.anchorId === anchorId : item.blockId === blockId)
      && item.start === start && item.end === end)
    if (duplicate) {
      setNotice('This passage is already highlighted.')
      dismissSelection()
      return
    }

    setSavingHighlight(true)
    try {
      const highlight: Highlight = { page: sourcePage, text, blockId, anchorId, start, end, color }
      if (onCreateHighlight) highlight.id = await onCreateHighlight(highlight, anchorId ?? String(blockId))
      setHighlights((previous) => [...previous, highlight])
      setHighlightFilter((current) => current === 'all' ? current : color)
      setSelection((current) => current === selection ? null : current)
      if (article.current?.contains(window.getSelection()?.anchorNode ?? null)) window.getSelection()?.removeAllRanges()
      setNotice('')
    } catch {
      setNotice('Could not save the highlight. Please try again.')
    } finally {
      setSavingHighlight(false)
    }
  }

  async function removeHighlight(highlight: Highlight) {
    try {
      if (onDeleteHighlight && highlight.id) await onDeleteHighlight(highlight.id)
      setHighlights((previous) => previous.filter((item) => item !== highlight))
    } catch {
      setNotice('Could not remove the highlight. Please try again.')
    }
  }

  function highlightedText(fragment: ReaderFragment) {
    const text = fragment.text
    const matches = highlights.filter((highlight) => highlight.anchorId
      ? highlight.anchorId === fragment.anchorId
      : highlight.blockId === fragment.id)
      .map((highlight) => ({ ...highlight, start: Math.max(0, highlight.start - fragment.blockOffset),
        end: Math.min(text.length, highlight.end - fragment.blockOffset) }))
      .filter((highlight) => highlight.end > highlight.start).sort((a, b) => a.start - b.start)
    const parts = []
    let cursor = 0
    for (const match of matches) {
      if (match.start < cursor) continue
      parts.push(text.slice(cursor, match.start))
      parts.push(<mark key={`${match.start}-${match.text}`} className={`demo-mark-${match.color}`}>{text.slice(match.start, match.end)}</mark>)
      cursor = match.end
    }
    parts.push(text.slice(cursor))
    return parts
  }

  return (
    <div className={`demo-reader${dark ? ' demo-reader-dark' : ''}${focus ? ' demo-reader-focus' : ''}${showAudio ? ' demo-reader-listening' : ''}`}
      style={{ '--reader-brightness': brightness / 100 } as CSSProperties}>
      <header className="demo-reader-header">
        {!focus && <>
          <button className="demo-plain" onClick={leaveReader}>← <span>Library</span></button>
          <div className="demo-reader-title"><strong>{book.title}</strong>
            {currentChapter && <span className="reader-current-chapter" aria-label="Current chapter" title={currentChapter.label} aria-live="polite">{currentChapter.label}</span>}
            {book.isDemo && <span>Demo book</span>}
          </div>
        </>}
        <div className="demo-reader-tools">
          <button type="button" className="demo-pill" aria-expanded={showAudio} aria-controls="reader-page-audio"
            onClick={() => setShowAudio(!showAudio)}>Listen to this page</button>
          <ReaderToolbar timer={timer} sourcePages={sourcePages} fontSize={fontSize}
            brightness={brightness} spacing={spacing} dark={dark} focus={focus}
            onFontSize={changeFontSize} onBrightness={setBrightness} onSpacing={setSpacing}
            onTheme={focus ? setFocusDark : setNormalDark} onFocus={() => setFocus(!focus)} />
          {!focus && <button className="demo-pill demo-notebook-toggle" aria-expanded={showNotebook}
            onClick={() => setShowNotebook(!showNotebook)}>Notebook</button>}
        </div>
      </header>

      <main className="demo-reader-layout">
        <section ref={paper} className="demo-paper" aria-label="Book page">
          <button className="demo-round demo-page-arrow demo-arrow-left" aria-label="Previous page" disabled={displayPage === 1} onClick={() => navigate(displayPage - 1)}>‹</button>
          <div ref={viewport} className="demo-page-viewport">
          <article ref={article} className="demo-prose" style={{ fontSize, lineHeight: lineHeights[spacing] }} onMouseUp={() => captureSelection()} onKeyUp={(event) => { if (event.key !== 'Escape') captureSelection() }}>
            {!visiblePage && <p role="status">Preparing pages…</p>}
            {visiblePage?.fragments.map((fragment) => fragment.heading
              ? <h1 key={fragment.start}>{fragment.text}</h1>
              : <p key={fragment.start} data-block-id={fragment.id} data-block-offset={fragment.blockOffset}>{highlightedText(fragment)}</p>)}
          </article>
          </div>
          {selection && (
            <div ref={selectionMenu} className={`demo-selection-bar${selection.below ? ' demo-selection-below' : ''}`}
              style={{ '--selection-x': `${selection.x}px`, '--selection-y': `${selection.y}px` } as CSSProperties}
              role="group" aria-label="Selected text actions" onMouseDown={(event) => event.preventDefault()}>
              <div className="demo-selection-colors" role="group" aria-label="Highlight color">
                {highlightColors.map((color) => (
                  <button key={color} type="button" className={`demo-selection-swatch demo-mark-${color}`}
                    aria-label={`Highlight in ${color}`} title={`Highlight in ${color}`}
                    disabled={savingHighlight} onClick={() => void saveHighlight(color)} />
                ))}
              </div>
              <div className="demo-selection-actions">
                <button type="button" onClick={showMeaning}>
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 6c-2-2-5-2-9-1v14c4-1 7-1 9 1 2-2 5-2 9-1V5c-4-1-7-1-9 1v14" /></svg>
                  Meaning
                </button>
                <button type="button" onClick={startSelectionNote}>
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 20H4V4h16v8m-3 2v8m-4-4h8M8 8h8m-8 4h5" /></svg>
                  Add note
                </button>
                <button type="button" onClick={listenToSelection}>
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9H3Zm13 0a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12" /></svg>
                  Listen
                </button>
              </div>
            </div>
          )}
          <button className="demo-round demo-page-arrow demo-arrow-right" aria-label="Next page" disabled={displayPage >= pages.length && !hasMore} onClick={() => navigate(displayPage + 1)}>›</button>
          <div className="demo-pagination">
            <div className="demo-pagination-position">
              <span aria-live="polite">Page {page} of {book.pageCount}</span>
              <progress aria-label="Book progress" value={page} max={book.pageCount || 1} />
            </div>
            {atBookEnd && onFinishBook && <button type="button" className="demo-primary reader-finish-book"
              disabled={finishingBook} onClick={() => void finishBook()}>
              {finishingBook ? 'Finishing…' : bookFinished ? 'Review book' : 'Finish Book'}
            </button>}
          </div>
        </section>

        {!focus && <aside className={`demo-sidebar${showNotebook ? ' demo-sidebar-open' : ''}`} aria-label="Reading notebook">
          <div className="demo-tabs" role="tablist" aria-label="Notebook sections">
            {(['Miso', 'Notes', 'Highlights', 'Words'] as const).map((label) => <button key={label} role="tab" id={`demo-tab-${label}`} aria-controls="demo-notebook-panel" aria-selected={tab === label} onClick={() => setTab(label)}>
              {label === 'Miso' ? pet.name : label}{label !== 'Miso' && ` (${label === 'Notes' ? notes.length : label === 'Highlights' ? highlights.length : words.length})`}
            </button>)}
          </div>
          <div id="demo-notebook-panel" className={`demo-notebook-list${tab === 'Miso' ? ' reader-miso-panel' : ' reader-notebook-with-miso'}`} role="tabpanel" aria-labelledby={`demo-tab-${tab}`}>
            <div className="reader-miso-slot" hidden={tab !== 'Miso'}><ReaderChat bookId={book.id} token={token} isDemo={book.isDemo} active={tab === 'Miso'}
              readUntil={currentReadEnd} currentPage={page} completedAt={timer.summary?.endedAt} onSaveNote={saveNote} /></div>
            {tab === 'Notes' && (
              <MisoNotebook tab="Notes" hasItems={notes.length > 0}
                happy={misoReward?.tab === 'Notes'} footer={
                  <ReaderNotesComposer page={notePage} draft={draft} inputRef={noteInput} notebookOpen={showNotebook}
                    bookTitle={book.title} pageContent={visiblePage?.fragments.map((fragment) => fragment.text).join('\n') ?? ''} token={token}
                    saving={saving} onDraftChange={setDraft} onSubmit={addNote} onSaveVoice={saveNote} />
                }>
                {notes.map((note, index) => {
                  const timestamp = note.createdAt ? noteTimestamp(note.createdAt) : null
                  return (
                    <div className="demo-note reader-saved-note" key={note.id ?? index}>
                      <div className="demo-note-meta">
                        <button type="button" className="reader-note-page" onClick={() => navigateSource(note.page)}>Page {note.page}</button>
                        <div className="reader-note-details">
                          {timestamp && <time dateTime={note.createdAt} title={timestamp.title}>{timestamp.label}</time>}
                          <button type="button" className="demo-delete-note" aria-label="Delete note"
                            disabled={saving} onClick={() => void deleteNote(index)}>×</button>
                        </div>
                      </div>
                      <p>{note.text}</p>
                    </div>
                  )
                })}
              </MisoNotebook>
            )}
            {tab === 'Highlights' && (
              <MisoNotebook tab="Highlights" hasItems={highlights.length > 0}>
                <div className="demo-highlight-filters" role="group" aria-label="Filter by color">
                  <span>Filter by color</span>
                  <div className="demo-highlight-swatches">
                    <button type="button" className="demo-highlight-all" aria-pressed={highlightFilter === 'all'}
                      onClick={() => setHighlightFilter('all')}>All</button>
                    {highlightColors.map((color) => (
                      <button key={color} type="button" className={`demo-highlight-swatch demo-mark-${color}`}
                        aria-label={`Filter ${color} highlights`} title={`Filter ${color} highlights`}
                        aria-pressed={highlightFilter === color} onClick={() => setHighlightFilter(color)} />
                    ))}
                  </div>
                </div>
                {visibleHighlights.length === 0 && (
                  <p className="demo-highlight-empty">{highlightFilter === 'all' ? 'No highlights yet.' : `No ${highlightFilter} highlights yet.`}</p>
                )}
                {visibleHighlights.map((highlight) => {
                  const block = blocks.find((item) => highlight.anchorId ? item.anchorId === highlight.anchorId : item.id === highlight.blockId)
                  return (
                    <div className={`demo-highlight-card demo-mark-${highlight.color}`}
                      key={highlight.id ?? `${highlight.blockId}:${highlight.start}:${highlight.end}`}>
                      <div className="demo-highlight-meta">
                        {block ? (
                          <button type="button" className="demo-highlight-page" onClick={() => {
                            userMoved.current = true
                            setAnchor({ blockId: block.id, offset: highlight.start })
                            setSelection(null)
                            setShowNotebook(false)
                          }}>Page {highlight.page}</button>
                        ) : <span className="demo-highlight-page">Page {highlight.page}</span>}
                        <button type="button" className="demo-highlight-remove" aria-label="Remove highlight"
                          onClick={() => void removeHighlight(highlight)}>×</button>
                      </div>
                      <blockquote>“{highlight.text}”</blockquote>
                    </div>
                  )
                })}
              </MisoNotebook>
            )}
            {tab === 'Words' && <SavedWordsPanel words={words} token={token} onLookup={(word) => requestMeaning(word, page)}
              onPronounce={(word) => speakText(word, 'en')} onPage={navigateSource} onDelete={deleteWord} happy={misoReward?.tab === 'Words'} />}
          </div>
        </aside>}
      </main>
      {reviewOpen && <BookReviewDialog title={book.title} token={token} page={book.pageCount} onClose={() => setReviewOpen(false)}
        onSave={async (review) => {
          if (!onSaveReview) throw new Error('Sign in to save a review.')
          await onSaveReview(review)
          setNotice('Review saved to My journal.')
          return true
        }} />}
      {timer.summary && !reviewOpen && <ReadingTimerSummary summary={timer.summary} onBreak={leaveReader} onContinue={timer.dismissSummary} />}
      {wordRequest && <WordMeaningDialog request={wordRequest} token={token}
        existing={words.find(({ word }) => normalizeWord(word) === wordRequest.word)}
        onClose={() => setWordRequest(null)} onPronounce={(word) => speakText(word, 'en')} onSave={saveWord} />}
      {(loadingMessage || loadingError) && <div className={`demo-load-status${loadingError ? ' demo-load-error' : ''}`} role="status">
        {loadingError || loadingMessage}{loadingError && <button className="demo-pill" onClick={onRetry}>Retry</button>}
      </div>}
      {notice && <div className="demo-notice" role="status">{notice}<button aria-label="Dismiss message" onClick={() => setNotice('')}>×</button></div>}
      {showAudio && <ReaderAudioBar onClose={() => setShowAudio(false)} context={{ bookId: book.id, sourcePage: page,
        text: visiblePage?.fragments.map((fragment) => fragment.text).join(' ') ?? '' }}
        audio={audio} token={token} onUnavailable={setNotice} />}
    </div>
  )
}
