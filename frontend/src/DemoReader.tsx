import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react'
import { paginateReader, readerBlocks as demoBlocks, type ReaderBlock, type ReaderFragment, type ReaderPage } from './readerPagination'
import type { Book } from './libraryStore'
import type { TextAnchor } from './apiClient'
import './DemoReader.css'

type Props = {
  book: Book
  onBack: () => void
  onRead: (page: number, anchor?: TextAnchor, visibleEnd?: number, userAdvanced?: boolean) => Promise<void>
  onSaveNote: (page: number, text: string) => Promise<void>
  blocks?: ReaderBlock[]
  initialNotes?: ReaderNote[]
  initialHighlights?: Highlight[]
  initialWords?: { word: string; meaning: string }[]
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
}
export type Highlight = { id?: string; page: number; text: string; blockId: number; start: number; end: number; color: 'yellow' | 'purple' }
export type ReaderNote = { id?: string; page: number; text: string }
type Tab = 'Chatbot' | 'Notes' | 'Highlights' | 'Words'
const emptyWords: { word: string; meaning: string }[] = []

export default function DemoReader({ book, onBack, onRead, onSaveNote, blocks = demoBlocks,
  initialNotes, initialHighlights, initialWords = emptyWords, onCreateNote, onDeleteNote,
  onCreateHighlight, onDeleteHighlight, onLoadMore, hasMore = false, loadingMessage, loadingError, onRetry, onTextSizeChange }: Props) {
  const [anchor, setAnchor] = useState(() => {
    const saved = book.lastAnchor?.block_id ? blocks.find((block) => block.anchorId === book.lastAnchor?.block_id) : undefined
    const block = saved ?? blocks.find((item) => item.sourcePage >= book.page) ?? blocks[0]
    return { blockId: block?.id ?? 0, offset: saved ? book.lastAnchor?.offset ?? 0 : 0 }
  })
  const [pages, setPages] = useState<ReaderPage[]>([])
  const [tab, setTab] = useState<Tab>('Notes')
  const [fontSize, setFontSize] = useState(() => book.textSize ?? 19)
  const [settings, setSettings] = useState(false)
  const [dark, setDark] = useState(false)
  const [seconds, setSeconds] = useState(25 * 60)
  const [running, setRunning] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [selection, setSelection] = useState<{ text: string; blockId: number; start: number; end: number; sourcePage: number } | null>(null)
  const [showNotebook, setShowNotebook] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const article = useRef<HTMLElement>(null)
  const userMoved = useRef(false)
  const [notes, setNotes] = useState<ReaderNote[]>(() => initialNotes ?? Object.entries(book.notes).map(([number, text]) => ({ page: Number(number), text })))
  const [highlights, setHighlights] = useState<Highlight[]>(initialHighlights ?? [])
  const words = initialWords
  const exactPage = pages.findIndex((item) => item.fragments.some((fragment) => fragment.id === anchor.blockId
    && anchor.offset >= fragment.blockOffset && anchor.offset < fragment.blockOffset + fragment.text.length))
  const followingPage = pages.findIndex((item) => item.fragments.some((fragment) => fragment.id > anchor.blockId))
  const pageIndex = exactPage >= 0 ? exactPage : followingPage >= 0 ? followingPage : Math.max(0, pages.length - 1)
  const visiblePage = pages[pageIndex]
  const page = visiblePage?.fragments.find((fragment) => !fragment.heading)?.sourcePage ?? book.page
  const displayPage = pageIndex + 1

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
        if (width > 0 && height > 0) setPages(paginateReader(width, height, fontSize, blocks))
      })
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(surface)
    void document.fonts.ready.then(schedule)
    schedule()
    return () => { cancelled = true; observer.disconnect(); cancelAnimationFrame(frame) }
  }, [fontSize, blocks])

  const reportRead = useEffectEvent((fragment: ReaderFragment, visibleEnd: number, advanced: boolean) =>
    onRead(fragment.sourcePage, { block_id: fragment.anchorId ?? String(fragment.id), offset: fragment.blockOffset }, visibleEnd, advanced))
  useEffect(() => {
    const first = visiblePage?.fragments.find((fragment) => !fragment.heading) ?? visiblePage?.fragments[0]
    const advanced = userMoved.current
    userMoved.current = false
    if (first && visiblePage) void reportRead(first, visiblePage.fragments[visiblePage.fragments.length - 1].sourcePage, advanced)
      .catch(() => setNotice('Could not save your reading position.'))
  }, [visiblePage])

  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setSeconds((remaining) => Math.max(0, remaining - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [running])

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
    const text = draft.trim()
    if (!text || saving) return
    setSaving(true)
    try {
      if (onCreateNote) {
        const saved = await onCreateNote(page, text)
        setNotes((previous) => [...previous, saved])
      } else {
        const combined = [...notes.filter((note) => note.page === page).map((note) => note.text), text].join('\n\n')
        await onSaveNote(page, combined)
        setNotes((previous) => [...previous, { page, text }])
      }
      setDraft('')
      setNotice(onCreateNote ? 'Note saved.' : 'Note added for this session.')
    } catch {
      setNotice('Could not save your note. Please try again.')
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

  function captureSelection() {
    const selected = window.getSelection()
    if (!selected?.rangeCount || selected.isCollapsed || !article.current?.contains(selected.anchorNode)
      || !article.current.contains(selected.focusNode)) { setSelection(null); return }
    const range = selected.getRangeAt(0)
    const node = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer as Element : range.startContainer.parentElement
    const paragraph = node?.closest<HTMLElement>('[data-block-id]')
    if (!paragraph || !paragraph.contains(range.endContainer)) { setSelection(null); return }
    const prefix = range.cloneRange()
    prefix.selectNodeContents(paragraph)
    prefix.setEnd(range.startContainer, range.startOffset)
    const blockId = Number(paragraph.dataset.blockId)
    const block = blocks.find((item) => item.id === blockId)
    if (!block) return
    const start = Number(paragraph.dataset.blockOffset) + prefix.toString().length
    const text = range.toString()
    setSelection({ text, blockId, start, end: start + text.length, sourcePage: block.sourcePage })
  }

  function highlightedText(fragment: ReaderFragment) {
    const text = fragment.text
    const matches = highlights.filter((highlight) => highlight.blockId === fragment.id)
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
    <div className={`demo-reader${dark ? ' demo-reader-dark' : ''}`}>
      <header className="demo-reader-header">
        <button className="demo-plain" onClick={onBack}>← <span>Library</span></button>
        <div className="demo-reader-title"><strong>{book.title}</strong><span>{book.isDemo ? 'Demo book' : `PDF page ${page} of ${book.pageCount}`}</span></div>
        <div className="demo-reader-tools">
          <button className="demo-pill" aria-label={running ? 'Pause focus timer' : 'Start focus timer'}
            onClick={() => { if (seconds === 0) setSeconds(1500); setRunning(!running) }}>
            <span aria-hidden="true">◷</span> {String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}
          </button>
          <div className="demo-settings-anchor">
            <button className="demo-pill" aria-expanded={settings} aria-label="Text size" onClick={() => setSettings(!settings)}>Aa</button>
            {settings && <label className="demo-font-settings">Text size <output>{fontSize}px</output>
              <input aria-label="Reading text size" type="range" min="15" max="30" value={fontSize} onChange={(event) => changeFontSize(Number(event.target.value))} />
            </label>}
          </div>
          <button className="demo-round" aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => setDark(!dark)}>{dark ? '☀' : '☾'}</button>
          <button className="demo-pill demo-notebook-toggle" aria-expanded={showNotebook} onClick={() => setShowNotebook(!showNotebook)}>Notebook</button>
        </div>
      </header>

      <main className="demo-reader-layout">
        <section className="demo-paper" aria-label="Book page">
          <button className="demo-round demo-page-arrow demo-arrow-left" aria-label="Previous page" disabled={displayPage === 1} onClick={() => navigate(displayPage - 1)}>‹</button>
          <div ref={viewport} className="demo-page-viewport">
          <article ref={article} className="demo-prose" style={{ fontSize }} onMouseUp={captureSelection} onKeyUp={captureSelection}>
            {!visiblePage && <p role="status">Preparing pages…</p>}
            {visiblePage?.fragments.map((fragment) => fragment.heading
              ? <h1 key={fragment.start}>{fragment.text}</h1>
              : <p key={fragment.start} data-block-id={fragment.id} data-block-offset={fragment.blockOffset}>{highlightedText(fragment)}</p>)}
          </article>
          </div>
          {selection && <div className="demo-selection-bar">
            <span>Selected text</span><button className="demo-pill" onClick={async () => {
              if (!highlights.some((highlight) => highlight.blockId === selection.blockId && highlight.start === selection.start && highlight.end === selection.end)) {
                const highlight: Highlight = { ...selection, page: selection.sourcePage, color: 'yellow' }
                try {
                  if (onCreateHighlight) highlight.id = await onCreateHighlight(highlight, blocks.find((block) => block.id === selection.blockId)?.anchorId ?? String(selection.blockId))
                  setHighlights((previous) => [...previous, highlight])
                } catch { setNotice('Could not save the highlight. Please try again.'); return }
              }
              setSelection(null); setTab('Highlights'); window.getSelection()?.removeAllRanges()
            }}>Highlight</button>
          </div>}
          <button className="demo-round demo-page-arrow demo-arrow-right" aria-label="Next page" disabled={displayPage >= pages.length && !hasMore} onClick={() => navigate(displayPage + 1)}>›</button>
        </section>

        <aside className={`demo-sidebar${showNotebook ? ' demo-sidebar-open' : ''}`} aria-label="Reading notebook">
          <div className="demo-tabs" role="tablist" aria-label="Notebook sections">
            {(['Chatbot', 'Notes', 'Highlights', 'Words'] as const).map((label) => <button key={label} role="tab" id={`demo-tab-${label}`} aria-controls="demo-notebook-panel" aria-selected={tab === label} onClick={() => setTab(label)}>
              {label}{label !== 'Chatbot' && ` (${label === 'Notes' ? notes.length : label === 'Highlights' ? highlights.length : words.length})`}
            </button>)}
          </div>
          <div id="demo-notebook-panel" className="demo-notebook-list" role="tabpanel" aria-labelledby={`demo-tab-${tab}`}>
            {tab === 'Chatbot' && <div className="demo-chat-placeholder">
              <span aria-hidden="true">✦</span>
              <h2>Your reading companion</h2>
              <p>Ask about this book or summarize what you’ve read so far.</p>
              <p className="demo-chat-status">Chatbot is not connected yet.</p>
            </div>}
            {tab === 'Notes' && notes.map((note, index) => <div className="demo-note" key={index}>
              <div className="demo-note-meta"><button onClick={() => navigateSource(note.page)}>SOURCE PAGE {note.page}</button>
                <button className="demo-delete-note" aria-label="Delete note" disabled={saving} onClick={() => void deleteNote(index)}>×</button></div>
              <p>{note.text}</p>
            </div>)}
            {tab === 'Highlights' && highlights.map((highlight, index) => <div className="demo-note" key={index}>
              <div className="demo-note-meta"><button onClick={() => navigateSource(highlight.page)}>SOURCE PAGE {highlight.page}</button>
                <button aria-label="Remove highlight" onClick={async () => {
                  try {
                    if (onDeleteHighlight && highlight.id) await onDeleteHighlight(highlight.id)
                    setHighlights((previous) => previous.filter((item) => item !== highlight))
                  } catch { setNotice('Could not remove the highlight. Please try again.') }
                }}>×</button></div>
              <p><mark className={`demo-mark-${highlight.color}`}>{highlight.text}</mark></p>
            </div>)}
            {tab === 'Words' && words.map(({ word, meaning }) => <div className="demo-note" key={word}><strong>{word}</strong><p>{meaning}</p></div>)}
          </div>
          {tab !== 'Chatbot' && <form className="demo-note-form" onSubmit={addNote}>
            <label className="onboarding-sr-only" htmlFor="demo-note">Write a note for page {page}</label>
            <input id="demo-note" placeholder="Write a note…" value={draft} maxLength={2000} onChange={(event) => setDraft(event.target.value)} />
            <button className="demo-primary" disabled={!draft.trim() || saving}>{saving ? 'Adding…' : 'Add'}</button>
          </form>}
        </aside>
      </main>
      {(loadingMessage || loadingError) && <div className={`demo-load-status${loadingError ? ' demo-load-error' : ''}`} role="status">
        {loadingError || loadingMessage}{loadingError && <button className="demo-pill" onClick={onRetry}>Retry</button>}
      </div>}
      {notice && <div className="demo-notice" role="status">{notice}<button aria-label="Dismiss message" onClick={() => setNotice('')}>×</button></div>}
      <footer className="demo-reader-footer">
        <div className="demo-pagination">
          <button className="demo-round" aria-label="Previous page" disabled={displayPage === 1} onClick={() => navigate(displayPage - 1)}>‹</button>
          <span aria-live="polite">Page {displayPage} of {pages.length || 1}{hasMore ? '+' : ''}</span>
          <progress aria-label="Book progress" value={displayPage} max={pages.length || 1} />
          <button className="demo-round" aria-label="Next page" disabled={displayPage >= pages.length && !hasMore} onClick={() => navigate(displayPage + 1)}>›</button>
        </div>
        <button className="demo-primary" onClick={() => setNotice('Audio will be available when text-to-speech is connected.')}><span aria-hidden="true">▷</span> Listen</button>
      </footer>
    </div>
  )
}
