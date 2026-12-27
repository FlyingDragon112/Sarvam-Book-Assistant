import { useEffect, useRef, useState, type FormEvent } from 'react'
import Brand from './Brand'
import './Onboarding.css'

const steps = [
  { illustration: 'name', title: 'Hi! What should we call you?', description: '', feedback: 'Nice to meet you!' },
  { illustration: 'language', title: 'Which language feels like home?', description: "We'll use it to explain words and recap your books.", feedback: 'बढ़िया! (Great choice!)' },
  { illustration: 'goals', title: 'What brings you here?', description: 'Pick as many as you like.', feedback: "Great goals. We'll help you get there." },
  { illustration: 'frequency', title: 'How often do you want to read?', description: 'Start small. You can change this later.', feedback: 'Your first streak starts today!' },
]

const languages = [
  { code: 'en', native: 'English', english: 'English' },
  { code: 'hi', native: 'हिन्दी', english: 'Hindi' },
  { code: 'bn', native: 'বাংলা', english: 'Bengali' },
  { code: 'ta', native: 'தமிழ்', english: 'Tamil' },
  { code: 'te', native: 'తెలుగు', english: 'Telugu' },
  { code: 'mr', native: 'मराठी', english: 'Marathi' },
  { code: 'gu', native: 'ગુજરાતી', english: 'Gujarati' },
  { code: 'kn', native: 'ಕನ್ನಡ', english: 'Kannada' },
  { code: 'ml', native: 'മലയാളം', english: 'Malayalam' },
  { code: 'pa', native: 'ਪੰਜਾਬੀ', english: 'Punjabi' },
  { code: 'or', native: 'ଓଡ଼ିଆ', english: 'Odia' },
]

const goals = [
  { label: 'Read more books', color: 'coral', glyph: '▤' },
  { label: 'Remember what I read', color: 'yellow', glyph: '◆' },
  { label: 'Build a daily habit', color: 'lavender', glyph: '▦' },
  { label: 'Learn new words', color: 'mint', glyph: 'Aa' },
]

const readingFrequencies = [
  { label: 'A few minutes daily', glyph: '✦' },
  { label: '3 to 4 times a week', glyph: '▦' },
  { label: 'On weekends', glyph: '☀' },
  { label: 'Whenever I can', glyph: '◷' },
]

export type OnboardingAnswers = {
  name: string
  languages: string[]
  goals: string[]
  frequency: string
}

function toggleSelection(selected: string[], value: string) {
  return selected.includes(value) ? selected.filter((selectedValue) => selectedValue !== value) : [...selected, value]
}

export default function Onboarding({ onComplete }: { onComplete: (answers: OnboardingAnswers) => Promise<void> }) {
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>([])
  const [selectedGoals, setSelectedGoals] = useState<string[]>([])
  const [frequency, setFrequency] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const question = steps[step]
  const lastStep = step === steps.length - 1
  const answered = [name.trim().length > 0, selectedLanguages.length > 0, selectedGoals.length > 0, frequency.length > 0][step]

  useEffect(() => {
    headingRef.current?.focus()
  }, [step])

  async function continueOnboarding(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!answered || saving) return
    if (!lastStep) {
      setStep(step + 1)
      return
    }

    setError('')
    setSaving(true)
    try {
      await onComplete({ name: name.trim(), languages: selectedLanguages, goals: selectedGoals, frequency })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Couldn’t save your answers. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page onboarding-page onboarding-intro">
      <header>
        <div className="page-header">
          <Brand />
          <p className="onboarding-step">Step {step + 1} of {steps.length}</p>
        </div>
        <div className="onboarding-progress" aria-hidden="true">
          {steps.map(({ title }, index) => <span key={title} className={index <= step ? 'filled' : ''} />)}
        </div>
      </header>

      <main className="onboarding-main">
        <div className="onboarding-illustration" data-illustration={question.illustration} aria-hidden="true" />

        <form className="onboarding-form" onSubmit={continueOnboarding} aria-labelledby="onboarding-title">
          <div className="onboarding-question">
            <h1 id="onboarding-title" ref={headingRef} tabIndex={-1}>{question.title}</h1>
            {question.description && <p>{question.description}</p>}
          </div>

          {step === 0 && (
            <input className="onboarding-name" aria-label="Your name" placeholder="Your name"
              name="name" autoComplete="given-name" maxLength={100} required
              value={name} onChange={(event) => setName(event.target.value)} />
          )}

          {step === 1 && (
            <div className="language-grid" role="group" aria-label="Languages. Choose one or more.">
              {languages.map(({ code, native, english }) => (
                <button className="language-pill" key={code} type="button"
                  aria-pressed={selectedLanguages.includes(code)}
                  onClick={() => setSelectedLanguages((selected) => toggleSelection(selected, code))}>
                  <span lang={code}>{native}</span>
                  <span>{english}</span>
                </button>
              ))}
            </div>
          )}

          {step === 2 && (
            <div className="goal-grid" role="group" aria-label="Reading goals. Choose one or more.">
              {goals.map(({ label, color, glyph }) => (
                <button className="goal-option" key={label} type="button"
                  aria-pressed={selectedGoals.includes(label)}
                  onClick={() => setSelectedGoals((selected) => toggleSelection(selected, label))}>
                  <span className={`option-icon ${color}`} aria-hidden="true">{glyph}</span>
                  <span>{label}</span>
                  <span className="option-check" aria-hidden="true">✓</span>
                </button>
              ))}
            </div>
          )}

          {step === 3 && (
            <fieldset className="frequency-options" disabled={saving}>
              <legend className="onboarding-sr-only">Reading frequency</legend>
              {readingFrequencies.map(({ label, glyph }) => (
                <label className="frequency-option" key={label}>
                  <span className="option-icon" aria-hidden="true">{glyph}</span>
                  <span>{label}</span>
                  <input type="radio" name="frequency" value={label} checked={frequency === label}
                    onChange={() => setFrequency(label)} required />
                </label>
              ))}
            </fieldset>
          )}

          <div className="onboarding-acknowledgment" role="status">
            {(step === 0 || answered) && <p>
              {step === 0 ? (
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                  <path d="M4 4h16v12H9l-5 4V4Z" />
                </svg>
              ) : <span aria-hidden="true">✦</span>} {question.feedback}
            </p>}
          </div>
          {error && <p className="feedback feedback-error" role="alert">{error}</p>}

          <div className="onboarding-actions">
            {step > 0 && (
              <button className="onboarding-back" type="button" disabled={saving}
                onClick={() => { setError(''); setStep(step - 1) }}>
                <span aria-hidden="true">←</span> Back
              </button>
            )}
            <button className="auth-button primary-button onboarding-continue" type="submit" disabled={!answered || saving}>
              {saving ? 'Saving…' : lastStep ? 'Open my library' : 'Continue'} <span aria-hidden="true">→</span>
            </button>
          </div>
        </form>
      </main>
    </div>
  )
}
