// Run from frontend/: node tests/pdf-flow.mjs (temporary playwright install + Edge).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { isolatedBackend } from './isolated-backend.mjs'

const backendGuard = await isolatedBackend()
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5192', '--strictPort', '--bypass-lock'], {
  windowsHide: true, stdio: 'inherit', env: backendGuard.env,
})
const userId = '11111111-1111-4111-8111-111111111111'
const bookId = '22222222-2222-4222-8222-222222222222'
let book
let notes = []
let highlights = []
let shortPages = false
let authenticated = false
let refreshCount = 0
let expireBookRequest = false
const sessionResponse = () => ({ message: 'Logged in.', user: { id: userId },
  session: { access_token: `test-access-${refreshCount}`, refresh_token: 'test-refresh', expires_in: 3600 }, onboarding_required: false })
const saved = new Map()
const parseCounts = new Map()
const windows = []
const chats = []
let transcriptions = 0
let browser
try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error('Vite did not start')
    try { if ((await fetch('http://127.0.0.1:5192')).ok) break } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  page.setDefaultTimeout(15000)
  await page.addInitScript(() => {
    window.stoppedTracks = 0
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => ({ getTracks: () => [{ stop() { window.stoppedTracks++ } }] }) })
    window.MediaRecorder = class {
      static isTypeSupported() { return true }
      constructor() { this.mimeType = 'audio/webm'; this.state = 'inactive' }
      start() { this.state = 'recording' }
      stop() {
        this.state = 'inactive'
        queueMicrotask(() => {
          this.ondataavailable?.({ data: new Blob(['recorded question'], { type: this.mimeType }) })
          this.onstop?.()
        })
      }
    }
  })
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace('/api', '')
    const method = request.method()
    const payload = request.headers()['content-type']?.includes('application/json') ? request.postDataJSON() : null
    let response
    if (path === '/reader/chat/transcribe') {
      transcriptions++
      response = { text: 'What did Mira notice?', language: 'en-IN' }
    }
    else if (path === '/auth/login') { authenticated = true; response = sessionResponse() }
    else if (path === '/auth/refresh') {
      if (!authenticated) { await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ detail: 'No saved session.' }) }); return }
      refreshCount++
      response = sessionResponse()
    } else if (path === '/auth/logout') { authenticated = false; response = { message: 'Logged out.' } }
    else if (path === '/auth/me') response = { name: 'Reader', onboarding_required: false }
    else if (path === '/books' && method === 'GET') {
      if (expireBookRequest) { expireBookRequest = false; await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }); return }
      response = book ? [book] : []
    }
    else if (path === '/reading-sessions') response = []
    else if (path === '/books/upload') {
      book = { id: bookId, user_id: userId, title: 'Uploaded book', total_pdf_pages: 6,
        pdf_storage_path: `${userId}/${bookId}/document.pdf`, last_source_page: 1, last_text_anchor: null,
        last_read_at: null, created_at: new Date().toISOString(), status: 'reading', text_size: 19 }
      response = book
    } else if (path === `/books/${bookId}/reader`) response = { book, pages: [...saved.values()].filter((row) => row.status === 'completed'), notes, highlights, words: [] }
    else if (path === `/books/${bookId}/load`) {
      windows.push(payload)
      const first = payload.current_page ?? 1
      const last = Math.min(6, payload.current_page === null ? payload.n : first + payload.n)
      const rows = []
      for (let number = first; number <= last; number++) {
        if (!saved.has(number)) {
          parseCounts.set(number, (parseCounts.get(number) ?? 0) + 1)
          saved.set(number, { page_num_pdf: number, status: 'processing', page_content: null })
        } else if (saved.get(number).status === 'processing') {
          saved.set(number, { page_num_pdf: number, status: 'completed', page_content: { blocks: [
            { block_id: `p${number}-b1`, layout_tag: 'paragraph', text: `Source page ${number}. ` + (shortPages ? 'A short test passage.' : 'Mira watched the boats return across the quiet bay. '.repeat(55)) },
          ] } })
        }
        rows.push(saved.get(number))
      }
      response = { ready: rows.every((row) => row.status === 'completed'), first_page: first, last_page: last, pages: rows }
    } else if (path === `/books/${bookId}/chat` && method === 'POST') {
      chats.push(payload)
      response = { answer: 'Mira watched the boats return. [PDF page 1]', read_through_page: payload.read_until.source_page, condensed: false }
    } else if (path === `/books/${bookId}` && method === 'PATCH') {
      const size = payload.text_size ?? book.text_size ?? 19
      Object.assign(book, payload, { last_read_at: new Date().toISOString() })
      book.last_text_anchor = { ...book.last_text_anchor, font_size: size }
      book.text_size = size
      response = book
    } else if (path === `/books/${bookId}/notes` && method === 'POST') {
      response = { id: `note-${notes.length + 1}`, ...payload }
      notes.push(response)
    } else if (path.startsWith('/notes/') && method === 'DELETE') {
      notes = notes.filter((note) => note.id !== path.split('/').at(-1))
      await route.fulfill({ status: 204 }); return
    } else if (path === `/books/${bookId}/highlights` && method === 'POST') {
      response = { id: `highlight-${highlights.length + 1}`, ...payload }
      highlights.push(response)
    } else throw new Error(`Unexpected request: ${method} ${path}`)
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(response) })
  })
  async function login() {
    await page.getByLabel('Email', { exact: true }).fill('reader@example.com')
    await page.getByLabel('Password', { exact: true }).fill('test-password')
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.getByRole('button', { name: /Upload PDF/ }).waitFor()
    await page.waitForFunction(() => !document.querySelector('.library-upload')?.disabled)
  }
  await page.goto('http://127.0.0.1:5192')
  await login()
  await page.locator('input[type=file]').setInputFiles({ name: 'Uploaded book.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-test') })
  await page.locator('.demo-prose p[data-block-id]').first().waitFor()
  assert.equal(windows[0].current_page, null)
  assert.equal(windows[0].n, 5)
  assert.deepEqual([...parseCounts.keys()], [1, 2, 3, 4, 5])
  await page.getByRole('tab', { name: 'Miso', exact: true }).click()
  await page.getByRole('button', { name: "Summarize what I've read so far", exact: true }).click()
  assert.equal(await page.getByLabel('Ask about your book', { exact: true }).inputValue(), "Summarize what I've read so far")
  assert.equal(chats.length, 0, 'Quick actions must only fill the draft')
  await page.getByLabel('Ask about your book', { exact: true }).fill("Summarize what I've read so far in three sentences.")
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.locator('.reader-chat-assistant').waitFor()
  assert.equal(chats.length, 1)
  assert.equal(chats[0].question, "Summarize what I've read so far in three sentences.")
  assert.equal(chats[0].history.length, 0)
  assert.equal(chats[0].read_until.source_page, 1)
  assert.ok(chats[0].read_until.offset > 0 && chats[0].read_until.offset < saved.get(1).page_content.blocks[0].text.length)
  await page.getByRole('tab', { name: 'Notes (0)', exact: true }).click()
  await page.getByRole('tab', { name: 'Miso', exact: true }).click()
  assert.equal(await page.locator('.reader-chat-assistant').count(), 1)
  await page.getByLabel('Ask about your book', { exact: true }).fill('Explain that in Hindi.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.reader-chat-assistant').length === 2)
  assert.equal(chats[1].history.length, 2)
  await page.getByRole('button', { name: 'Record a question', exact: true }).click()
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('#reader-chat-question')?.value === 'What did Mira notice?')
  assert.equal(transcriptions, 1)
  assert.equal(chats.length, 2, 'Transcription must wait for explicit Send')
  assert.ok(await page.evaluate(() => window.stoppedTracks > 0))
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.reader-chat-assistant').length === 3)
  await page.getByRole('button', { name: 'Record a question', exact: true }).click()
  await page.getByRole('button', { name: 'Discard recording', exact: true }).click()
  assert.equal(transcriptions, 1)
  await page.getByRole('tab', { name: 'Notes (0)', exact: true }).click()
  console.log('Chat uses the visible read boundary, preserves tab history, and sends follow-up context: passed')
  console.log('Saaras voice input fills an editable draft, waits for Send, releases the microphone, and supports discard: passed')
  for (let attempt = 0; attempt < 14; attempt++) {
    if ((await page.locator('.demo-pagination-position span').innerText()).includes('Page 3')) break
    await page.getByRole('button', { name: 'Next page', exact: true }).last().click()
    await page.waitForTimeout(100)
  }
  await page.waitForFunction(() => document.querySelector('.demo-pagination-position span')?.textContent?.includes('Page 3'))
  await page.waitForTimeout(2500)
  assert.ok(windows.some((window) => window.current_page === 3 && window.n === 3))
  assert.ok(saved.has(6))
  assert.ok([...parseCounts.values()].every((count) => count === 1))
  await page.getByPlaceholder('Write a note…').fill('A persistent note')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Delete note' }).waitFor()
  assert.equal(notes.length, 1)
  await page.getByRole('button', { name: 'Display settings', exact: true }).click()
  await page.getByLabel('Reading text size').fill('25')
  await page.waitForTimeout(600)
  assert.equal(book.text_size, 25)
  const savedAnchor = { ...book.last_text_anchor }
  const submitted = parseCounts.size
  expireBookRequest = true
  await page.reload()
  await page.locator('.book-card').filter({ hasText: 'Uploaded book' }).waitFor()
  assert.equal(await page.getByLabel('Email', { exact: true }).count(), 0)
  await page.locator('.book-card').filter({ hasText: 'Uploaded book' }).click()
  await page.getByRole('button', { name: 'Delete note' }).waitFor()
  assert.equal(notes.length, 1)
  assert.ok(book.last_source_page >= 2)
  assert.ok(savedAnchor.block_id.startsWith('p2-') || savedAnchor.block_id.startsWith('p3-'))
  await page.getByRole('button', { name: 'Display settings', exact: true }).click()
  assert.equal(await page.getByLabel('Reading text size').inputValue(), '25')
  assert.ok(refreshCount >= 2, 'Session restore and expired-request refresh must both work')
  assert.ok([...parseCounts.values()].every((count) => count === 1))
  assert.ok(parseCounts.size >= submitted)
  await page.getByRole('button', { name: 'Close display settings' }).click()
  await page.getByRole('button', { name: 'Delete note' }).click()
  await page.getByRole('button', { name: 'Delete note' }).waitFor({ state: 'hidden' })
  assert.equal(notes.length, 0)
  const fits = await page.evaluate(() => {
    const viewport = document.querySelector('.demo-page-viewport')
    return viewport.scrollHeight <= viewport.clientHeight + 1 && document.documentElement.scrollHeight <= innerHeight + 1
  })
  assert.ok(fits)
  console.log('Initial five pages, read-ahead, persistent notes/position/font, refresh login, and token renewal: passed')
  book = undefined
  saved.clear(); parseCounts.clear(); windows.length = 0
  notes = []; highlights = []; shortPages = true
  await page.reload()
  await page.getByRole('button', { name: /Upload PDF/ }).waitFor()
  await page.waitForFunction(() => !document.querySelector('.library-upload')?.disabled)
  await page.locator('input[type=file]').setInputFiles({ name: 'Short.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-test') })
  await page.locator('.demo-prose p[data-block-id]').first().waitFor()
  await page.waitForTimeout(2500)
  assert.deepEqual([...parseCounts.keys()], [1, 2, 3, 4, 5])
  assert.ok(windows.every((window) => window.current_page === null), 'Short pages must not trigger automatic unbounded prefetch')
  await page.getByRole('button', { name: 'Next page', exact: true }).last().click()
  await page.waitForTimeout(2500)
  assert.ok(saved.has(6), 'Explicit forward navigation loads the next source pages')
  assert.ok([...parseCounts.values()].every((count) => count === 1))
  console.log('Short-page books load only the initial batch until the user advances: passed')
  await page.locator('.demo-reader-header .demo-plain').click()
  await page.getByRole('button', { name: 'Profile', exact: true }).click()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.getByLabel('Email', { exact: true }).waitFor()
  await page.reload()
  await page.getByLabel('Email', { exact: true }).waitFor()
  console.log('Explicit sign-out survives refresh: passed')
} finally {
  await browser?.close()
  server.kill()
  await backendGuard.close()
}
