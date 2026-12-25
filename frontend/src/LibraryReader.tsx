import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import type { Book } from './libraryStore'

type Props = {
  book: Book
  onBack: () => void
  onRead: (page: number) => Promise<void>
  onSaveNote: (page: number, text: string) => Promise<void>
  onFinish: () => Promise<void>
}

export default function LibraryReader({ book, onBack, onRead, onSaveNote, onFinish }: Props) {
  const [page, setPage] = useState(book.page)
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [renderedPage, setRenderedPage] = useState<number | null>(null)
  const [renderError, setRenderError] = useState('')
  const [note, setNote] = useState(book.notes[book.page] ?? '')
  const [saving, setSaving] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const recordRead = useEffectEvent((pageNumber: number) => onRead(pageNumber))

  useEffect(() => {
    const controller = new AbortController()
    let loaded: PDFDocumentProxy | undefined

    async function load() {
      try {
        const { openPdf } = await import('./pdfDocument')
        const task = await openPdf(book.file, controller.signal)
        try {
          loaded = await task.promise
        } catch (error) {
          await task.destroy()
          throw error
        }
        if (controller.signal.aborted) await loaded.destroy()
        else setPdf(loaded)
      } catch {
        if (!controller.signal.aborted) setRenderError('This PDF couldn’t be opened.')
      }
    }
    void load()
    return () => {
      controller.abort()
      void loaded?.destroy().catch(() => {})
    }
  }, [book.file])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!pdf || !canvas) return
    const document = pdf
    const surface = canvas
    let cancelled = false
    let rendering: RenderTask | undefined

    async function draw() {
      try {
        const pdfPage = await document.getPage(page)
        if (cancelled) return
        const original = pdfPage.getViewport({ scale: 1 })
        const viewport = pdfPage.getViewport({ scale: 1800 / Math.max(original.width, original.height) })
        surface.width = Math.ceil(viewport.width)
        surface.height = Math.ceil(viewport.height)
        surface.style.aspectRatio = `${viewport.width} / ${viewport.height}`
        rendering = pdfPage.render({ canvas: surface, viewport })
        await rendering.promise
        if (!cancelled) {
          setRenderedPage(page)
          void recordRead(page)
        }
      } catch {
        if (!cancelled) setRenderError('This page couldn’t be displayed.')
      }
    }
    void draw()
    return () => {
      cancelled = true
      rendering?.cancel()
    }
  }, [pdf, page])

  function goToPage(next: number) {
    setRenderError('')
    setRenderedPage(null)
    setPage(next)
    setNote(book.notes[next] ?? '')
  }

  async function save(action: () => Promise<void>) {
    setSaving(true)
    try {
      await action()
    } finally {
      setSaving(false)
    }
  }

  const ready = renderedPage === page

  return (
    <section className="library-reader" aria-labelledby="reader-title">
      <button className="library-outline" type="button" onClick={onBack}>← Back to library</button>
      <h1 id="reader-title">{book.title}</h1>
      <div className="reader-controls">
        <button className="library-outline" type="button" disabled={page <= 1 || saving}
          onClick={() => goToPage(page - 1)}>← Previous page</button>
        <p aria-live="polite">Page {page} of {book.pageCount}</p>
        <button className="library-outline" type="button" disabled={page >= book.pageCount || saving}
          onClick={() => goToPage(page + 1)}>Next page →</button>
      </div>
      <div className="reader-page" aria-busy={!ready && !renderError}>
        {renderError && <p role="alert">{renderError}</p>}
        {!ready && !renderError && <p role="status">Loading page…</p>}
        <canvas ref={canvasRef} hidden={!ready} role="img" aria-label={`Page ${page} of ${book.title}`} />
      </div>
      {ready && (
        <form className="reader-notes library-card" onSubmit={(event) => {
          event.preventDefault()
          void save(() => onSaveNote(page, note.trim()))
        }}>
          <label htmlFor="reader-note">Notes for page {page}</label>
          <textarea id="reader-note" maxLength={2000} rows={3} value={note}
            onChange={(event) => setNote(event.target.value)} />
          <div className="reader-controls">
            <button className="library-outline" type="submit"
              disabled={saving || note.trim() === (book.notes[page] ?? '')}>Save note</button>
            {page === book.pageCount && (
              <button className="auth-button primary-button" type="button" disabled={saving || book.finished}
                onClick={() => void save(onFinish)}>{book.finished ? 'Finished' : 'Mark as finished'}</button>
            )}
          </div>
        </form>
      )}
    </section>
  )
}
