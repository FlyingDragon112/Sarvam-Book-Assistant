import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  defaultExplanationLanguage, explanationLanguages, lookupWord,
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
  request: WordLookupRequest
  existing?: SavedWord
  onClose: () => void
  onPronounce: (word: string) => void
  onSave: (meaning: WordMeaning, request: WordLookupRequest) => Promise<void>
}

export function WordMeaningDialog({ request, existing, onClose, onPronounce, onSave }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [language, setLanguage] = useState<ExplanationLanguage>(defaultExplanationLanguage)
  const [result, setResult] = useState<WordMeaning | null>(null)
  const [loading, setLoading] = useState(!existing)
  const [lookupError, setLookupError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const entry = existing ?? result
  const translation = entry?.translations[language]
  const currentLanguage = explanationLanguages.find(({ code }) => code === language)
  const moreLanguages = explanationLanguages.slice(5)

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  useEffect(() => {
    if (existing) return
    const controller = new AbortController()
    void lookupWord(request, controller.signal).then((meaning) => {
      if (!controller.signal.aborted) setResult(meaning)
    }).catch(() => {
      if (!controller.signal.aborted) setLookupError('Couldn’t look up this word. Try again.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [request, existing])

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
      {!loading && !entry && !lookupError && <p>No sample meaning for this word. Try astrolabe, vellum, or spindle.</p>}
      {entry && <>
        <p className="reader-word-definition">{entry.meaning}</p>
        <div className="reader-language-picker" role="group" aria-label="Explain in">
          <span>Explain in</span>
          <div className="reader-language-options">
            {explanationLanguages.slice(0, 5).map(({ code, name, native }) => (
              <button key={code} type="button" lang={code} aria-label={name} aria-pressed={language === code}
                onClick={() => setLanguage(code)}>{native}</button>
            ))}
            <select aria-label="More explanation languages"
              value={moreLanguages.some(({ code }) => code === language) ? language : ''}
              onChange={(event) => setLanguage(event.target.value as ExplanationLanguage)}>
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
          ) : <p>A sample explanation in {currentLanguage?.name} is unavailable.</p>}
        </section>
        <footer className="reader-word-footer">
          <span>Sample dictionary</span>
          <button type="button" className="demo-primary" disabled={saving || Boolean(existing)}
            onClick={() => void saveWord()}>{existing ? 'Word saved' : saving ? 'Saving…' : 'Save word'}</button>
        </footer>
        {saveError && <p role="alert">{saveError}</p>}
      </>}
    </dialog>
  )
}

export function SavedWordsPanel({ words, onLookup, onPronounce, onPage }: {
  words: SavedWord[]
  onLookup: (word: string) => void
  onPronounce: (word: string) => void
  onPage: (page: number) => void
}) {
  const [query, setQuery] = useState('')
  const [language, setLanguage] = useState<ExplanationLanguage>(defaultExplanationLanguage)
  const languageName = explanationLanguages.find(({ code }) => code === language)?.name

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (query.trim()) onLookup(query)
  }

  return (
    <div className="reader-saved-words">
      <form className="reader-word-search" onSubmit={submit}>
        <input type="search" aria-label="Look up a word" placeholder="Look up a word" value={query} maxLength={200}
          onChange={(event) => setQuery(event.target.value)} />
        <button type="submit" className="reader-word-icon" aria-label="Look up" disabled={!query.trim()}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10" cy="10" r="6" /><path d="m15 15 5 5" /></svg>
        </button>
      </form>
      {words.length === 0 && <p className="reader-word-empty">Look up a word or select one in the book to save it here.</p>}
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
              <button type="button" className="reader-word-page" onClick={() => onPage(word.page)}>Page {word.page}</button>
            </header>
            <p>{word.meaning}</p>
            {translation && <span className="reader-word-badge">{languageName} · <span lang={language}>{translation.term}</span></span>}
          </article>
        )
      })}
    </div>
  )
}
