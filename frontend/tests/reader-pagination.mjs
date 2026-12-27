// Optional browser regression check: npm install --no-save --package-lock=false playwright
// Then run from frontend/: node tests/reader-pagination.mjs (uses installed Edge).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { isolatedBackend } from './isolated-backend.mjs'

const backendGuard = await isolatedBackend()
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5191', '--strictPort', '--bypass-lock'], {
  cwd: process.cwd(), windowsHide: true, stdio: 'inherit', env: backendGuard.env,
})
let browser
try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error('Test server failed to start')
    try { if ((await fetch('http://127.0.0.1:5191')).ok) break } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  page.setDefaultTimeout(5000)
  await page.goto('http://127.0.0.1:5191/?preview=library')
  await page.locator('.book-card').first().click()
  await page.waitForFunction(() => document.querySelector('.demo-prose p[data-block-id]'))
  const expected = await page.evaluate(async () => {
    const { readerBlocks } = await import('/src/readerPagination.ts')
    return readerBlocks.filter((block) => !block.heading).map((block) => block.text).join('')
  })
  const displaySettings = page.getByRole('button', { name: 'Display settings', exact: true })
  const counts = []
  for (const [width, height, size] of [[1366, 768, 15], [1366, 768, 30], [390, 844, 30], [390, 844, 15]]) {
    await page.setViewportSize({ width, height })
    if (await displaySettings.getAttribute('aria-expanded') !== 'true') await displaySettings.click()
    await page.getByLabel('Reading text size').fill(String(size))
    await page.waitForTimeout(200)
    while (await page.getByRole('button', { name: 'Previous page', exact: true }).last().isEnabled()) {
      await page.getByRole('button', { name: 'Previous page', exact: true }).last().click()
    }
    const collected = []
    let count = 0
    for (let index = 1; index <= 200; index++) {
      const result = await page.evaluate(() => {
        const viewport = document.querySelector('.demo-page-viewport')
        const prose = document.querySelector('.demo-prose')
        return {
          fits: prose.getBoundingClientRect().bottom <= viewport.getBoundingClientRect().bottom + 1,
          noScroll: viewport.scrollHeight <= viewport.clientHeight + 1,
          text: [...prose.querySelectorAll('p[data-block-id]')].map((element) => element.textContent).join(''),
          pageFits: document.documentElement.scrollHeight <= innerHeight + 1,
        }
      })
      assert.ok(result.fits && result.noScroll && result.pageFits, `Overflow at ${width}x${height}, ${size}px, page ${index}`)
      collected.push(result.text)
      count++
      const next = page.getByRole('button', { name: 'Next page', exact: true }).last()
      if (await next.isDisabled()) break
      await next.click()
    }
    counts.push(count)
    assert.equal(collected.join(''), expected, 'No text may be dropped or duplicated between pages')
    console.log(`${width}x${height}, ${size}px: ${count} pages; no overflow; all text preserved`)
  }
  assert.ok(counts[1] > counts[0], 'Larger type should produce more pages')
  assert.ok(counts[2] > counts[3], 'Smaller mobile type should produce fewer pages')
  await page.getByRole('button', { name: 'Notebook', exact: true }).click()
  await page.getByPlaceholder('Write a note…').fill('First test note')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByPlaceholder('Write a note…').fill('Keep this second note')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  assert.equal(await page.locator('.demo-note').count(), 2)
  await page.getByRole('button', { name: 'Delete note', exact: true }).first().click()
  assert.equal(await page.locator('.demo-note').count(), 1)
  assert.ok((await page.locator('.demo-note').innerText()).includes('Keep this second note'))
  console.log('Note deletion removes only the chosen note')
} finally {
  await browser?.close()
  server.kill()
  await backendGuard.close()
}
