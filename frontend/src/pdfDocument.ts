import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

export async function openPdf(file: File, signal?: AbortSignal) {
  const data = new Uint8Array(await file.arrayBuffer())
  signal?.throwIfAborted()
  return getDocument({
    data,
    isEvalSupported: false,
  })
}

export async function countPdfPages(file: File) {
  const task = await openPdf(file)
  try {
    return (await task.promise).numPages
  } finally {
    await task.destroy()
  }
}
