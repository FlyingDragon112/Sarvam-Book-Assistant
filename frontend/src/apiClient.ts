export const apiOrigin = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export async function narrationRequest(text: string, language: string, rate: number, signal: AbortSignal, readerToken?: string) {
  const token = readerToken || authSession?.session.access_token || (await refreshAuthSession()).session.access_token
  if (signal.aborted) throw new DOMException('Narration cancelled.', 'AbortError')
  return apiRequest<{ audio: string; content_type: string }>('/reader/narration', token,
    { method: 'POST', body: JSON.stringify({ text, language, rate }), signal })
}

export async function authenticatedReaderRequest<T>(path: string, payload: unknown, signal: AbortSignal, readerToken?: string) {
  const token = readerToken || authSession?.session.access_token || (await refreshAuthSession()).session.access_token
  signal.throwIfAborted()
  return apiRequest<T>(path, token, { method: 'POST', body: payload instanceof FormData ? payload : JSON.stringify(payload), signal })
}

export type AuthResult = {
  message: string; user: { id: string; email?: string }; onboarding_required: boolean
  session: { access_token: string; refresh_token?: string; expires_in?: number; expires_at?: number }
}
let authSession: AuthResult | null = null
let refreshing: Promise<AuthResult> | null = null
let signingOut = false
const sessionListeners = new Set<(session: AuthResult | null) => void>()
const userTokens = new Set<string>()

export function acceptAuthSession(result: AuthResult | null) {
  if (!result || authSession?.user.id !== result.user.id) userTokens.clear()
  authSession = result
  if (result) {
    if (!result.session.expires_at) result.session.expires_at = Math.floor(Date.now() / 1000) + (result.session.expires_in || 3600)
    userTokens.add(result.session.access_token)
  }
  for (const listener of sessionListeners) listener(result)
}

export function subscribeAuthSession(listener: (session: AuthResult | null) => void) {
  sessionListeners.add(listener)
  return () => { sessionListeners.delete(listener) }
}

export function completeSessionOnboarding() {
  if (authSession) acceptAuthSession({ ...authSession, onboarding_required: false })
}

export function refreshAuthSession(): Promise<AuthResult> {
  if (signingOut) return Promise.reject(new ApiError(401, 'Signing out.'))
  // Shared between startup, timers, and expired requests. No tokens in localStorage.
  refreshing ??= (async () => {
    const response = await fetch(`${apiOrigin}/auth/refresh`, { method: 'POST', credentials: 'same-origin', cache: 'no-store' })
    const result = await response.json().catch(() => null)
    if (!response.ok) {
      if (response.status === 401) acceptAuthSession(null)
      throw new ApiError(response.status, typeof result?.detail === 'string' ? result.detail : 'Could not restore your session. Please try again.')
    }
    if (typeof result?.session?.access_token !== 'string' || typeof result?.user?.id !== 'string') {
      throw new ApiError(502, 'The sign-in server returned an invalid session.')
    }
    acceptAuthSession(result as AuthResult)
    return result as AuthResult
  })().finally(() => { refreshing = null })
  return refreshing
}

export async function logoutAuthSession() {
  signingOut = true
  try {
    if (refreshing) await refreshing.catch(() => {})
    const token = authSession?.session.access_token
    const response = await fetch(`${apiOrigin}/auth/logout`, { method: 'POST', credentials: 'same-origin',
      headers: token ? { Authorization: `Bearer ${token}` } : {} })
    if (!response.ok) throw new ApiError(response.status, 'Could not sign out. Please try again.')
    acceptAuthSession(null)
  } catch (error) {
    throw new Error('Could not sign out. Check your connection and try again.', { cause: error })
  } finally {
    signingOut = false
  }
}

export async function apiRequest<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
  if (userTokens.has(token) && authSession && (authSession.session.expires_at ?? Infinity) * 1000 < Date.now() + 30000) {
    await refreshAuthSession()
  }
  const requestToken = userTokens.has(token) && authSession ? authSession.session.access_token : token
  const headers = new Headers(options.headers)
  headers.set('Authorization', `Bearer ${requestToken}`)
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  let response: Response
  try {
    response = await fetch(`${apiOrigin}${path}`, { ...options, credentials: 'same-origin', headers })
    if (response.status === 401 && userTokens.has(token)) {
      await refreshAuthSession()
      if (!userTokens.has(token) || !authSession) throw new ApiError(401, 'Your session changed. Please try again.')
      headers.set('Authorization', `Bearer ${authSession.session.access_token}`)
      response = await fetch(`${apiOrigin}${path}`, { ...options, credentials: 'same-origin', headers })
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (error instanceof ApiError) throw error
    throw new Error('Could not reach the server. Check your connection and try again.', { cause: error })
  }
  if (response.status === 204) return undefined as T
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const message = response.status === 401 ? 'Your session expired. Sign in again.'
      : typeof body?.detail === 'string' ? body.detail
      : [502, 503, 504].includes(response.status) ? `The server is unavailable or restarting (HTTP ${response.status}). Wait a moment and retry.`
      : `Request failed (HTTP ${response.status}). Please try again.`
    throw new ApiError(response.status, message)
  }
  return body as T
}

export type ReadCursor = { source_page: number; block_id: string; offset: number }
export type TextAnchor = { block_id: string; offset: number; read_until?: ReadCursor }
export type ReadPosition = { block_id?: string; offset?: number; font_size?: number; read_until?: ReadCursor; reading_days?: string[] }
export type CloudBook = {
  id: string; user_id: string; title: string; pdf_storage_path: string; total_pdf_pages: number; sample_id?: string
  last_source_page: number; last_text_anchor: ReadPosition | null; status: 'reading' | 'finished'; text_size?: number
  last_read_at: string | null; created_at: string
}

type PdfUploadPlan = {
  upload_url: string
  publishable_key: string
  ticket: { book_id: string; filename: string; size_bytes: number; expires_at: number; signature: string }
}

export async function uploadPdfFile(file: File, token: string): Promise<CloudBook> {
  // Leave headroom for multipart fields below Vercel's default 4.5 MB limit.
  if (file.size <= 4 * 1024 * 1024) {
    const body = new FormData()
    body.append('file', file)
    return apiRequest<CloudBook>('/books/upload', token, { method: 'POST', body })
  }
  const plan = await apiRequest<PdfUploadPlan>('/books/uploads/prepare', token, {
    method: 'POST', body: JSON.stringify({ filename: file.name, size_bytes: file.size }),
  })
  async function send() {
    const currentToken = userTokens.has(token) && authSession ? authSession.session.access_token : token
    return fetch(plan.upload_url, { method: 'POST', headers: {
      apikey: plan.publishable_key, Authorization: `Bearer ${currentToken}`,
      'Content-Type': 'application/pdf', 'x-upsert': 'false',
    }, body: file })
  }
  let response: Response
  try {
    response = await send()
    if (response.status === 401 && userTokens.has(token)) { await refreshAuthSession(); response = await send() }
  } catch {
    throw new Error('Could not upload the PDF to storage. Check your connection and retry.')
  }
  if (!response.ok) throw new Error(response.status === 413
    ? 'This PDF exceeds the storage upload limit. Choose a PDF of 25 MiB or smaller.'
    : 'Could not upload the PDF to storage. Check your connection and storage permissions, then retry.')
  return apiRequest<CloudBook>('/books/uploads/complete', token, { method: 'POST', body: JSON.stringify(plan.ticket) })
}
export type ParsedPage = {
  page_num_pdf: number; status: string
  page_content: { blocks: { block_id: string; text: string; layout_tag?: string; reading_order?: number }[] } | null
  error?: string | null
}
export type CloudNote = { id: string; source_page: number; content: string; created_at?: string }
export type CloudHighlight = { id: string; source_page: number; selected_text: string; color: string; text_anchor: { block_id: string; start: number; end: number } }
export type CloudWord = { id: string; source_page: number; word: string; meaning: string }
export type ReaderState = { book: CloudBook; pages: ParsedPage[]; notes: CloudNote[]; highlights: CloudHighlight[]; words: CloudWord[] }
export type WindowResult = { ready: boolean; first_page: number; last_page: number; pages: ParsedPage[] }
