import { useEffect, useState, type FormEvent } from 'react'
import Brand from './Brand'
import Library from './Library'
import Onboarding, { type OnboardingAnswers } from './Onboarding'
import './App.css'

type Mode = 'login' | 'signup'
type Feedback = { text: string; error?: boolean }
type Account = { userId: string; accessToken: string; needsOnboarding: boolean }

const apiOrigin = (import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? 'http://127.0.0.1:8000' : '')).replace(/\/+$/, '')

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

function GoogleIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
      <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5h6.6c3.9-3.6 6.1-8.8 6.1-14.9Z" />
      <path fill="#34A853" d="M24 44c5.5 0 10.2-1.8 13.5-4.6l-6.6-5c-1.8 1.2-4.2 1.9-6.9 1.9-5.3 0-9.8-3.6-11.4-8.4H5.8v5.2A20 20 0 0 0 24 44Z" />
      <path fill="#FBBC05" d="M12.6 27.9a12.4 12.4 0 0 1 0-7.8v-5.2H5.8a20 20 0 0 0 0 18.2l6.8-5.2Z" />
      <path fill="#EA4335" d="M24 11.7c3 0 5.7 1 7.8 3l5.9-5.8A19.2 19.2 0 0 0 24 4 20 20 0 0 0 5.8 14.9l6.8 5.2c1.6-4.8 6.1-8.4 11.4-8.4Z" />
    </svg>
  )
}

function AuthPage({ onAuthenticated }: { onAuthenticated: (account: Account) => void }) {
  const [mode, setMode] = useState<Mode>('login')
  const [password, setPassword] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const isSignup = mode === 'signup'
  const action = isSignup ? 'Sign up' : 'Log in'

  function changeMode(nextMode: Mode) {
    if (mode === nextMode) return
    setMode(nextMode)
    setPassword('')
    setPasswordVisible(false)
    setFeedback(null)
  }

  async function submitCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = new FormData(event.currentTarget).get('email')
    setFeedback(null)
    setPending(true)

    try {
      const response = await fetch(`${apiOrigin}/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      const result = await response.json().catch(() => null)

      if (response.ok && typeof result?.message === 'string') {
        setPassword('')
        setPasswordVisible(false)
        if (typeof result.session?.access_token === 'string' && typeof result.user?.id === 'string') {
          onAuthenticated({
            userId: result.user.id,
            accessToken: result.session.access_token,
            needsOnboarding: result.onboarding_required !== false,
          })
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
    <div className="page">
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
          <div className="mode-switch" role="group" aria-label="Choose log in or sign up">
            <button type="button" aria-pressed={!isSignup} disabled={pending} onClick={() => changeMode('login')}>Log in</button>
            <button type="button" aria-pressed={isSignup} disabled={pending} onClick={() => changeMode('signup')}>Sign up</button>
          </div>

          <form className="auth-form" aria-label={action} onSubmit={submitCredentials}>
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
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  placeholder={isSignup ? 'At least 8 characters' : 'Enter your password'}
                  minLength={isSignup ? 8 : 1}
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
              {pending ? (isSignup ? 'Signing up…' : 'Logging in…') : action}
            </button>
          </form>

          <div className="divider" aria-hidden="true">or</div>
          <button
            className="auth-button google-button"
            type="button"
            disabled={pending}
            onClick={() => setFeedback({ text: 'Google sign-in requires setup. You can continue with email.' })}
          >
            <GoogleIcon />
            Continue with Google
          </button>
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
  const [account, setAccount] = useState<Account | null>(null)
  const [onboardingComplete, setOnboardingComplete] = useState(false)
  const [name, setName] = useState('')
  const preview = import.meta.env.DEV ? new URLSearchParams(window.location.search).get('preview') : null
  const isOnboardingPreview = preview === 'onboarding'

  useEffect(() => {
    if (!account || account.needsOnboarding) return
    const controller = new AbortController()
    void fetch(`${apiOrigin}/auth/me`, {
      headers: { Authorization: `Bearer ${account.accessToken}` },
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) return
      const profile = await response.json()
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

    const response = await fetch(`${apiOrigin}/onboarding`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${account.accessToken}`,
      },
      body: JSON.stringify({
        name: answers.name,
        objective: answers.goals.join(', '),
        reading_frequency: answers.frequency,
      }),
    }).catch(() => {
      throw new Error('Couldn’t reach the server. Please try again.')
    })
    const result = await response.json().catch(() => null)
    if (!response.ok || result?.onboarding_required !== false) {
      if (response.status === 401) throw new Error('Your session has expired. Sign in again to save your answers.')
      throw new Error(typeof result?.detail === 'string' ? result.detail : 'Couldn’t save your answers. Please try again.')
    }

    // The onboarding API currently has no field for language preferences.
    try {
      localStorage.setItem(`pageling:languages:${account.userId}`, JSON.stringify(answers.languages))
    } catch {
      // Browser storage may be disabled. The server has already saved the profile.
    }
    setName(answers.name)
    setOnboardingComplete(true)
  }

  if (onboardingComplete || account?.needsOnboarding === false || preview === 'library') {
    const owner = account ? `account:${account.userId}` : 'preview'
    return <Library key={owner} owner={owner} name={name} />
  }

  if (account || isOnboardingPreview) return <Onboarding onComplete={saveOnboarding} />
  return <AuthPage onAuthenticated={setAccount} />
}

export default App
