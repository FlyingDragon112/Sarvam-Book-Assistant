// Optional browser test: install playwright locally, then node tests/voice-notes.mjs.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { isolatedBackend } from './isolated-backend.mjs'

const backendGuard = await isolatedBackend()
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5195', '--strictPort', '--bypass-lock'],
  { cwd: process.cwd(), windowsHide: true, stdio: 'inherit', env: backendGuard.env })
let browser
try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error('Vite failed to start')
    try { if ((await fetch('http://127.0.0.1:5195')).ok) break } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const requests = []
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
          this.ondataavailable?.({ data: new Blob(['test audio'], { type: this.mimeType }) })
          this.onstop?.()
        })
      }
    }
  })
  await page.route('**/api/reader/voice-note', async (route) => {
    requests.push(route.request().postDataBuffer().toString())
    await route.fulfill({ json: { text: 'Mira is patient with the star map.', degraded: null } })
  })
  await page.goto('http://127.0.0.1:5195/?preview=library')
  await page.evaluate(async () => {
    const { acceptAuthSession } = await import('/src/apiClient.ts')
    acceptAuthSession({ user: { id: 'test' }, session: { access_token: 'test-token', expires_in: 3600 } })
  })
  await page.locator('.book-card').first().click()
  await page.waitForFunction(() => document.querySelector('.demo-prose p[data-block-id]'))
  const title = await page.locator('.demo-reader-title strong').innerText()
  const content = await page.locator('.demo-prose').innerText()
  await page.getByRole('button', { name: 'Dictate a note', exact: true }).click()
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await page.getByLabel('Voice note transcript').waitFor()
  assert.equal(await page.getByLabel('Voice note transcript').inputValue(), 'Mira is patient with the star map.')
  assert.equal(requests.length, 1)
  assert.ok(requests[0].includes(title))
  assert.ok(requests[0].includes(content.split('\n').find((line) => line.length > 30)))
  assert.ok(await page.evaluate(() => window.stoppedTracks > 0))
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.locator('.reader-saved-note').filter({ hasText: 'Mira is patient with the star map.' }).waitFor()
  await page.getByRole('button', { name: 'Dictate a note', exact: true }).click()
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await page.getByRole('button', { name: 'Dictate a note', exact: true }).waitFor()
  assert.equal(requests.length, 1)
  console.log('Voice note recording, page context, review/save, microphone release, and discard: passed')
} finally {
  await browser?.close()
  server.kill()
  await backendGuard.close()
}
