import { useEffect, useState, type FormEvent } from 'react'
import Brand from './Brand'
import Library from './Library'
import Onboarding, { type OnboardingAnswers } from './Onboarding'
import { acceptAuthSession, apiOrigin, apiRequest, ApiError, completeSessionOnboarding, logoutAuthSession, refreshAuthSession, subscribeAuthSession, type AuthResult } from './apiClient'
import './App.css'

type Feedback = { text: string; error?: boolean }
type Account = { userId: string; email?: string; accessToken: string; needsOnboarding: boolean; expiresAt: number }

const features = [
  { title: 'Listen', description: 'Turn pages into audio', color: 'coral', icon: 'headphones' },
  { title: 'Talk it out', description: 'Speak your review, get a clean journal entry', color: 'yellow', icon: 'mic' },
  { title: 'Remember', description: 'Highlights, words and recaps saved per book', color: 'lavender', icon: 'bookmark' },
] as const

function FeatureIcon({ icon }: { icon: (typeof features)[number]['icon'] }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {icon === 'headphones' && <path d="M3 14v-2a9 9 0 0 1 18 0v2M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5Zm18 0h-3a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-5Z" />}
      {icon === 'mic' && <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1m-7 8v4m-3 0h6" /></>}
      {icon === 'bookmark' && <path d="M6 5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16l-6-4-6 4V5Z" />}
    </svg>
  )
}

function AuthPage({ onAuthenticated }: { onAuthenticated: (result: AuthResult) => void }) {
  const [password, setPassword] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)

  async function submitCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = new FormData(event.currentTarget).get('email')
    setFeedback(null)
    setPending(true)

    try {
      const response = await fetch(`${apiOrigin}/auth/login`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      const result = await response.json().catch(() => null)

      if (response.ok && typeof result?.message === 'string') {
        setPassword('')
        setPasswordVisible(false)
        if (typeof result.session?.access_token === 'string' && typeof result.user?.id === 'string') {
          onAuthenticated(result as AuthResult)
        } else {
          setFeedback({ text: result.message })
        }
      } else {
        const detail = result?.detail
        setFeedback({
          text: typeof detail === 'string' ? detail : 'We couldn’t complete your request. Please check your details and try again.',
          error: true,
        })
      }
    } catch {
      setFeedback({ text: 'Couldn’t reach the sign-in server. Please try again.', error: true })
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="page auth-page">
      <header className="page-header">
        <Brand />
        <p className="powered-by">Powered by Sarvam AI</p>
      </header>

      <main className="main-content">
        <section className="hero" aria-labelledby="page-title">
          <p className="hero-tag">Read • Listen • Remember</p>
          <h1 id="page-title">Read more books. Actually remember them.</h1>
          <p className="hero-description">Listen to your books, ask what words mean, and talk about what you read.</p>
        </section>

        <section className="auth-card" aria-label="Account access">
          <div className="book-sticker" aria-hidden="true"><span /><span /></div>
          <p>Log in or create your account</p>

          <form className="auth-form" aria-label="Continue with email" onSubmit={submitCredentials}>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required disabled={pending} />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <div className="password-field">
                <input
                  id="password"
                  name="password"
                  type={passwordVisible ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Password (8+ characters for a new account)"
                  minLength={1}
                  maxLength={1024}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  disabled={pending}
                />
                <button
                  className="password-toggle"
                  type="button"
                  aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                  onClick={() => setPasswordVisible(!passwordVisible)}
                  disabled={pending}
                >
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z" />
                    <circle cx="12" cy="12" r="2.5" />
                    {passwordVisible && <path d="m3 3 18 18" />}
                  </svg>
                </button>
              </div>
            </div>
            <button className="auth-button primary-button" type="submit" disabled={pending}>
              {pending ? 'Continuing…' : 'Continue'}
            </button>
          </form>

          {feedback && <p className={feedback.error ? 'feedback feedback-error' : 'feedback'} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
        </section>

        <ul className="feature-list" aria-label="Pageling features">
          {features.map(({ title, description, color, icon }) => (
            <li className="feature-card" key={title}>
              <div className="feature-heading">
                <span className={`feature-icon ${color}`}><FeatureIcon icon={icon} /></span>
                <h2>{title}</h2>
              </div>
              <p>{description}</p>
            </li>
          ))}
        </ul>
      </main>
    </div>
  )
}

function App() {
  const preview = import.meta.env.DEV ? new URLSearchParams(window.location.search).get('preview') : null
  const isPreview = preview === 'onboarding' || preview === 'library' || preview === 'profile'
  const [account, setAccount] = useState<Account | null>(null)
  const [restoring, setRestoring] = useState(!isPreview)
  const [restoreError, setRestoreError] = useState('')
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const [onboardingComplete, setOnboardingComplete] = useState(false)
  const [name, setName] = useState('')
  const isOnboardingPreview = preview === 'onboarding'

  useEffect(() => {
    if (isPreview) return
    let cancelled = false
    const unsubscribe = subscribeAuthSession((result) => {
      if (cancelled) return
      setAccount(result ? { userId: result.user.id, email: result.user.email, accessToken: result.session.access_token,
        needsOnboarding: result.onboarding_required !== false,
        expiresAt: result.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600 } : null)
      setOnboardingComplete(false)
      setRestoring(false)
      setRestoreError('')
      if (!result) setName('')
    })
    void refreshAuthSession().catch((cause) => {
      if (cancelled) return
      setRestoring(false)
      if (!(cause instanceof ApiError && cause.status === 401)) {
        setRestoreError('Could not restore your session. Check your connection and retry.')
      }
    })
    return () => { cancelled = true; unsubscribe() }
  }, [isPreview, restoreAttempt])

  useEffect(() => {
    if (!account) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try { await refreshAuthSession() }
      catch (cause) {
        if (!cancelled && !(cause instanceof ApiError && cause.status === 401)) timer = setTimeout(refresh, 30000)
      }
    }
    timer = setTimeout(refresh, Math.max(1000, account.expiresAt * 1000 - Date.now() - 60000))
    return () => { cancelled = true; clearTimeout(timer) }
  }, [account])

  useEffect(() => {
    if (!account || account.needsOnboarding) return
    const controller = new AbortController()
    void apiRequest<{ name: string | null }>('/auth/me', account.accessToken, { signal: controller.signal }).then((profile) => {
      if (!controller.signal.aborted && typeof profile?.name === 'string') setName(profile.name)
    }).catch(() => {})
    return () => controller.abort()
  }, [account])

  async function saveOnboarding(answers: OnboardingAnswers) {
    if (isOnboardingPreview) {
      setName(answers.name)
      setOnboardingComplete(true)
      return
    }
    if (!account) return

    const result = await apiRequest<{ onboarding_required: boolean }>('/onboarding', account.accessToken, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: answers.name,
        objective: answers.goals.join(', '),
        reading_frequency: answers.frequency,
      }),
    })
    if (result?.onboarding_required !== false) throw new Error('Could not complete onboarding. Please try again.')

    // The onboarding API currently has no field for language preferences.
    try {
      localStorage.setItem(`pageling:languages:${account.userId}`, JSON.stringify(answers.languages))
    } catch {
      // Browser storage may be disabled. The server has already saved the profile.
    }
    setName(answers.name)
    completeSessionOnboarding()
  }

  if (restoring || restoreError) return <main className="session-loading">
    <Brand />
    <p role="status">{restoreError || 'Restoring your session…'}</p>
    {restoreError && <button className="auth-button primary-button" onClick={() => {
      setRestoreError(''); setRestoring(true); setRestoreAttempt((attempt) => attempt + 1)
    }}>Retry</button>}
  </main>

  if (onboardingComplete || account?.needsOnboarding === false || preview === 'library' || preview === 'profile') {
    const owner = account ? `account:${account.userId}` : preview === 'profile' ? 'profile-preview' : 'preview'
    return <Library key={owner} owner={owner} name={name} email={account?.email} accessToken={account?.accessToken}
      profilePreview={preview === 'profile'} onSignOut={account ? logoutAuthSession : undefined} />
  }

  if (account || isOnboardingPreview) return <Onboarding onComplete={saveOnboarding} />
  return <AuthPage onAuthenticated={acceptAuthSession} />
}

export default App
