import { createServer } from 'node:http'

// Unintercepted requests (including pagehide keepalive saves) must never reach
// a developer's backend or a configured production API.
export async function isolatedBackend() {
  let intercepted = 0
  const guard = createServer((request, response) => {
    intercepted++
    request.resume()
    response.writeHead(503, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ detail: 'Browser test request was blocked by the isolated test backend.' }))
  })
  await new Promise((resolve, reject) => {
    guard.once('error', reject)
    guard.listen(0, '127.0.0.1', resolve)
  })
  const target = `http://127.0.0.1:${guard.address().port}`
  return {
    env: { ...process.env, API_PROXY_TARGET: target, VITE_API_URL: '/api' },
    target,
    async close() {
      guard.closeAllConnections()
      await new Promise((resolve) => guard.close(resolve))
      if (intercepted) console.log(`Isolated ${intercepted} unmocked test request(s); no live backend was contacted.`)
    },
  }
}
