// Diagnostic fixture: browser-encoded silence; never opens the microphone.
import { chromium } from 'playwright'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage()
  const bytes = await page.evaluate(async () => {
    const context = new AudioContext()
    const destination = context.createMediaStreamDestination()
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    gain.gain.value = 0
    oscillator.connect(gain).connect(destination)
    oscillator.start()
    const recorder = new MediaRecorder(destination.stream, { mimeType: 'audio/webm;codecs=opus' })
    const chunks = []
    const finished = new Promise((resolve) => {
      recorder.ondataavailable = (event) => chunks.push(event.data)
      recorder.onstop = async () => resolve(Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer())))
    })
    recorder.start()
    await new Promise((resolve) => setTimeout(resolve, 1200))
    recorder.stop()
    const result = await finished
    oscillator.stop()
    destination.stream.getTracks().forEach((track) => track.stop())
    await context.close()
    return result
  })
  await writeFile(join(tmpdir(), 'pageling-saaras-silence.webm'), Buffer.from(bytes))
  console.log('Browser-encoded silent WebM fixture created in the temporary directory.')
} finally {
  await browser.close()
}
