import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const source = (await readFile(new URL('../src/apiClient.ts', import.meta.url), 'utf8'))
  .replaceAll('import.meta.env.VITE_API_URL', 'undefined')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const client = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const originalFetch = globalThis.fetch
const calls = []
globalThis.fetch = async (url, options) => {
  calls.push({ url, options })
  if (url.endsWith('/auth/refresh')) return Response.json({ user: { id: 'reader' }, session: { access_token: 'restored-token', expires_in: 3600 } })
  return Response.json({ audio: 'bXAz', content_type: 'audio/mpeg' })
}
try {
  await client.narrationRequest('Hello', 'en', 1, new AbortController().signal, 'reader-token')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].options.headers.get('Authorization'), 'Bearer reader-token')
  calls.length = 0
  await client.narrationRequest('Hello', 'en', 1, new AbortController().signal)
  assert.equal(calls[0].url, '/api/auth/refresh')
  assert.equal(calls[1].options.headers.get('Authorization'), 'Bearer restored-token')
  calls.length = 0
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(client.narrationRequest('Hello', 'en', 1, controller.signal, 'reader-token'), { name: 'AbortError' })
  assert.equal(calls.length, 0)
  console.log('Narration uses the reader token, restores missing sessions, and respects cancellation: passed')
} finally {
  globalThis.fetch = originalFetch
}
