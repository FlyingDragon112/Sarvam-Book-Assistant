import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const source = (await readFile(new URL('../src/apiClient.ts', import.meta.url), 'utf8')).replaceAll('import.meta.env.VITE_API_URL', 'undefined')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const client = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const originalFetch = globalThis.fetch
const calls = []
const large = new File([new Uint8Array(4 * 1024 * 1024 + 1)], 'Large.pdf', { type: 'application/pdf' })
const small = new File(['%PDF-test'], 'Small.pdf', { type: 'application/pdf' })
const ticket = { book_id: 'book-id', filename: large.name, size_bytes: large.size, expires_at: 9999999999, signature: 'a'.repeat(64) }
const plan = { upload_url: 'https://example.supabase.co/storage/v1/object/books/owner/book-id/document.pdf', publishable_key: 'public-test-key', ticket }
const book = { id: 'book-id', title: 'Large' }
let storageFailure = false, expireStorage = false
globalThis.fetch = async (url, options) => {
  calls.push({ url, options })
  if (url === '/api/books/upload') return Response.json(book)
  if (url === '/api/books/uploads/prepare') return Response.json(plan)
  if (url === '/api/books/uploads/complete') return Response.json(book)
  if (url === '/api/auth/refresh') return Response.json({ message: 'Restored', user: { id: 'owner' },
    session: { access_token: 'renewed-token', expires_in: 3600 }, onboarding_required: false })
  if (url === plan.upload_url) {
    if (expireStorage) { expireStorage = false; return new Response('', { status: 401 }) }
    return new Response('{}', { status: storageFailure ? 403 : 200 })
  }
  throw new Error(`Unexpected test request: ${url}`)
}
try {
  assert.deepEqual(await client.uploadPdfFile(small, 'reader-token'), book)
  assert.equal(calls.length, 1)
  assert.ok(calls[0].options.body instanceof FormData, 'Small uploads keep the existing endpoint')
  calls.length = 0
  assert.deepEqual(await client.uploadPdfFile(large, 'reader-token'), book)
  assert.deepEqual(calls.map((call) => call.url), ['/api/books/uploads/prepare', plan.upload_url, '/api/books/uploads/complete'])
  assert.deepEqual(JSON.parse(calls[0].options.body), { filename: large.name, size_bytes: large.size })
  assert.equal(calls[1].options.body, large, 'Only Supabase receives the large file body')
  assert.equal(calls[1].options.headers.Authorization, 'Bearer reader-token')
  assert.equal(calls[1].options.headers.apikey, 'public-test-key')
  assert.deepEqual(JSON.parse(calls[2].options.body), ticket, 'Completion sends only the signed ticket')
  calls.length = 0; storageFailure = true
  await assert.rejects(client.uploadPdfFile(large, 'reader-token'), /Could not upload/)
  assert.ok(!calls.some((call) => call.url === '/api/books/uploads/complete'), 'A failed storage upload must not create a book')
  calls.length = 0; storageFailure = false; expireStorage = true
  client.acceptAuthSession({ message: 'Logged in', user: { id: 'owner' }, session: { access_token: 'old-token', expires_in: 3600 }, onboarding_required: false })
  await client.uploadPdfFile(large, 'old-token')
  const uploads = calls.filter((call) => call.url === plan.upload_url)
  assert.equal(uploads.length, 2)
  assert.equal(uploads[1].options.headers.Authorization, 'Bearer renewed-token')
  assert.ok(calls.some((call) => call.url === '/api/books/uploads/complete'))
  console.log('Small uploads, direct large-file storage, signed completion, failed-upload handling, and session renewal: passed')
} finally { globalThis.fetch = originalFetch }
