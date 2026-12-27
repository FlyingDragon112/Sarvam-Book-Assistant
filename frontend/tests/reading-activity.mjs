import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const cache = new Map()
async function loadModule(name) {
  if (cache.has(name)) return cache.get(name)
  let source = await readFile(new URL(`../src/${name}.ts`, import.meta.url), 'utf8')
  source = source.replaceAll('import.meta.env.VITE_API_URL', 'undefined')
  let compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
  for (const match of [...compiled.matchAll(/from (['"])(\.\/[^'"]+)\1/g)]) {
    const imported = await loadModule(match[2].slice(2))
    compiled = compiled.replace(match[0], `from '${imported.url}'`)
  }
  const url = `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
  const value = { url, module: await import(url) }
  cache.set(name, value)
  return value
}

const originalStorage = globalThis.localStorage
const data = new Map()
globalThis.localStorage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
try {
  const { cloudBookToBook, storageDayKey } = (await loadModule('libraryStore')).module
  const { currentReadingStreak, mergeReadingSessions, mergeBookActivity } = (await loadModule('readingSessions')).module
  const { getProfileDashboard } = (await loadModule('profileData')).module
  const owner = 'account:reader'
  const book = cloudBookToBook({ id: 'book', title: 'Book', total_pdf_pages: 170, last_source_page: 9,
    last_text_anchor: { reading_days: ['2026-12-24', '2026-12-25'], font_size: 24 },
    created_at: new Date(2026, 11, 20).toISOString(), last_read_at: new Date(2026, 11, 26, 10).toISOString(), status: 'reading' }, owner)
  assert.deepEqual(new Set(book.readingDays), new Set(['2026-12-24', '2026-12-25', '2026-12-26']))
  assert.equal(currentReadingStreak(book.readingDays, new Date(2026, 11, 26)), 3)
  assert.equal(currentReadingStreak(['2026-12-24', '2026-12-25'], new Date(2026, 11, 26)), 2, 'Yesterday’s streak must remain visible before reading today')
  assert.equal(currentReadingStreak(['2026-12-24'], new Date(2026, 11, 26)), 0)
  assert.equal(storageDayKey('2026-1-2'), '2026-01-02')

  const session = { bookId: 'book', startedAt: new Date(2026, 11, 25, 9).toISOString(), endedAt: new Date(2026, 11, 25, 9, 10).toISOString(),
    activeSeconds: 600, plannedSeconds: 600, sourcePagesRead: 2, completed: true }
  const merged = mergeReadingSessions([session], [{ ...session, activeSeconds: 300 }])
  assert.equal(merged.length, 1)
  assert.equal(merged[0].activeSeconds, 600)
  data.set(`pageling:reading-sessions:${owner}`, JSON.stringify([session]))
  const recovered = mergeBookActivity([{ ...book, readingDays: ['2026-12-26'] }], [session])
  assert.ok(recovered[0].readingDays.includes('2026-12-25'), 'Saved sessions must restore historical activity')
  const dashboard = getProfileDashboard(owner, [book], new Date(2026, 11, 26), false, [session])
  assert.equal(dashboard.minutes, 10, 'Local and cloud copies of a session must not double-count')
  assert.equal(dashboard.bestStreak, 3)
  const withNotes = getProfileDashboard(owner, [{ ...book, notes: { 1: 'A reading note' } }], new Date(2026, 11, 26), false, [session])
  assert.equal(withNotes.journal.length, 0, 'Notes must never appear as book reviews in My journal')
  assert.ok(dashboard.activity.has('2026-12-25'))
  console.log('Historical reading days, yesterday-only streaks, session recovery/deduplication, and profile activity: passed')
} finally {
  globalThis.localStorage = originalStorage
}
