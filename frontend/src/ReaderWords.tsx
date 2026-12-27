import MisoNotebook from './MisoNotebook'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  defaultExplanationLanguage, explanationLanguages, lookupWord, translateSavedWord,
  type ExplanationLanguage, type SavedWord, type WordLookupRequest, type WordMeaning,
} from './wordMeanings'
import './ReaderWords.css'

function SpeakerIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9H3Zm13 0a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12" /></svg>
}

function LanguageOptions({ languages = explanationLanguages }: { languages?: ReadonlyArray<(typeof explanationLanguages)[number]> }) {
  return languages.map(({ code, name, native }) => <option key={code} value={code}>{name} · {native}</option>)
}

type DialogProps = {
  token?: string
  request: WordLookupRequest
  existing?: SavedWord
  onClose: () => void
  onPronounce: (word: string) => void
  onSave: (meaning: WordMeaning, request: WordLookupRequest) => Promise<void>
}

export function WordMeaningDialog({ request, existing, onClose, onPronounce, onSave, token }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [language, setLanguage] = useState<ExplanationLanguage>(defaultExplanationLanguage)
  const [translationRequested, setTranslationRequested] = useState(!existing)
  const [result, setResult] = useState<WordMeaning | null>(null)
  const [loading, setLoading] = useState(!existing)
  const [lookupError, setLookupError] = useState('')
  const [lookupAttempt, setLookupAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const entry = result ?? existing
  const translation = entry?.translations[language]
  const currentLanguage = explanationLanguages.find(({ code }) => code === language)
  const moreLanguages = explanationLanguages.slice(5)

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  useEffect(() => {
    if (existing && !translationRequested) return
    if (existing?.translations[language]) return
    const controller = new AbortController()
    const lookup = existing?.id
      ? translateSavedWord(existing.id, language, controller.signal, token)
      : lookupWord({ ...request, language }, controller.signal, token)
    void lookup.then((meaning) => {
      if (!controller.signal.aborted) setResult((previous) => ({ ...meaning, meaning: existing?.meaning ?? meaning.meaning,
        translations: { ...existing?.translations, ...previous?.translations, ...meaning.translations } }))
    }).catch((error) => {
      if (!controller.signal.aborted) setLookupError(error instanceof Error ? error.message : 'Couldn’t look up this word. Try again.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [request, existing, language, token, lookupAttempt, translationRequested])

  function changeLanguage(next: ExplanationLanguage) {
    setTranslationRequested(true)
    setLanguage(next)
    setLookupError('')
  }

  async function saveWord() {
    if (!entry || existing || saving) return
    setSaving(true)
    setSaveError('')
    try {
      await onSave(entry, request)
    } catch {
      setSaveError('Couldn’t save this word. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} className="reader-word-dialog" aria-labelledby="reader-word-heading"
      onCancel={(event) => { event.preventDefault(); onClose() }}>
      <header className="reader-word-heading">
        <div>
          <h2 id="reader-word-heading">{entry?.word ?? request.word}</h2>
          <button type="button" className="reader-word-icon" aria-label="Pronounce word"
            onClick={() => onPronounce(entry?.word ?? request.word)}><SpeakerIcon /></button>
        </div>
        <button type="button" className="reader-word-close" aria-label="Close word meaning" onClick={onClose}>×</button>
      </header>
      {loading && <p role="status">Looking up the meaning…</p>}
      {lookupError && <p role="alert">{lookupError}</p>}
      {lookupError && <button type="button" className="demo-pill" onClick={() => { setLookupError(''); setLoading(true); setLookupAttempt((attempt) => attempt + 1) }}>Retry</button>}
      {entry && <>
        <p className="reader-word-definition">{entry.meaning}</p>
        <div className="reader-language-picker" role="group" aria-label="Explain in">
          <span>Explain in</span>
          <div className="reader-language-options">
            {explanationLanguages.slice(0, 5).map(({ code, name, native }) => (
              <button key={code} type="button" lang={code} aria-label={name} aria-pressed={language === code}
                onClick={() => changeLanguage(code)}>{native}</button>
            ))}
            <select aria-label="More explanation languages"
              value={moreLanguages.some(({ code }) => code === language) ? language : ''}
              onChange={(event) => changeLanguage(event.target.value as ExplanationLanguage)}>
              <option value="" disabled>More</option>
              <LanguageOptions languages={moreLanguages} />
            </select>
          </div>
        </div>
        <section className="reader-word-translation" aria-label={`${currentLanguage?.name} meaning`} aria-live="polite">
          <h3><span lang={language}>{currentLanguage?.native}</span> · Meaning</h3>
          {translation ? (
            <div lang={language}>
              <p>{translation.explanation}</p>
              {translation.example && <p className="reader-word-example">{translation.example}</p>}
            </div>
          ) : existing && !translationRequested ? (
            <button type="button" className="demo-pill" onClick={() => setTranslationRequested(true)}>Translate to {currentLanguage?.name}</button>
          ) : <p>{lookupError ? 'Explanation unavailable.' : `Looking up the meaning in ${currentLanguage?.name}…`}</p>}
        </section>
        <footer className="reader-word-footer">
          <span>Sarvam 105B</span>
          <button type="button" className="demo-primary" disabled={saving || Boolean(existing)}
            onClick={() => void saveWord()}>{existing ? 'Word saved' : saving ? 'Saving…' : 'Save word'}</button>
        </footer>
        {saveError && <p role="alert">{saveError}</p>}
      </>}
    </dialog>
  )
}

export function SavedWordsPanel({ words, onLookup, onPronounce, onPage, onDelete, happy }: {
  happy: boolean
  onDelete: (word: SavedWord) => Promise<void>
  words: SavedWord[]
  onLookup: (word: string) => void
  onPronounce: (word: string) => void
  onPage: (page: number) => void
}) {
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [language, setLanguage] = useState<ExplanationLanguage>(defaultExplanationLanguage)
  const languageName = explanationLanguages.find(({ code }) => code === language)?.name

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (query.trim()) onLookup(query)
  }

  async function remove(word: SavedWord) {
    if (deleting !== null) return
    setDeleting(word.id ?? word.word)
    setDeleteError('')
    try { await onDelete(word) }
    catch { setDeleteError('Couldn’t delete this word. Please try again.') }
    finally { setDeleting(null) }
  }

  const lookupForm = (
    <form className="reader-word-search" onSubmit={submit}>
      <input type="search" aria-label="Look up a word" placeholder="Look up a word" value={query} maxLength={200}
        onChange={(event) => setQuery(event.target.value)} />
      <button type="submit" className="reader-word-icon" aria-label="Look up" disabled={!query.trim()}>
        <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10" cy="10" r="6" /><path d="m15 15 5 5" /></svg>
      </button>
    </form>
  )

  return (
    <MisoNotebook tab="Words" hasItems={words.length > 0} happy={happy} footer={lookupForm}>
      <div className="reader-saved-words">
        {deleteError && <p role="alert">{deleteError}</p>}
        {words.length > 0 && (
          <label className="reader-word-display-language">
            Explanation language
            <select aria-label="Explanation language" value={language} onChange={(event) => setLanguage(event.target.value as ExplanationLanguage)}>
              <LanguageOptions />
            </select>
          </label>
        )}
        {words.map((word) => {
          const translation = word.translations[language]
          return (
            <article className="reader-saved-word" key={word.id ?? word.word}>
              <header>
                <div>
                  <h3>{word.word}</h3>
                  <button type="button" className="reader-word-icon" aria-label={`Pronounce ${word.word}`} onClick={() => onPronounce(word.word)}><SpeakerIcon /></button>
                </div>
                <div>
                  <button type="button" className="reader-word-page" onClick={() => onPage(word.page)}>Page {word.page}</button>
                  <button type="button" className="reader-word-icon" aria-label={`Delete ${word.word}`}
                    title="Delete word" disabled={deleting !== null} onClick={() => void remove(word)}>×</button>
                </div>
              </header>
              <p>{word.meaning}</p>
              {translation && <span className="reader-word-badge">{languageName} · <span lang={language}>{translation.term}</span></span>}
            </article>
          )
        })}
      </div>
    </MisoNotebook>
  )
}
