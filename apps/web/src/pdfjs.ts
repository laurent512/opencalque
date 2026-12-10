/*
 * The PDF reader, loaded on demand: it is larger than the rest of the app. It reads a PDF that is
 * imported as a plan to trace over, and draws the sheets of one being exported, to look at them.
 */

export async function loadPdfjs() {
  const pdfjs = await import('pdfjs-dist')
  // Running the "worker" code on this thread avoids a separate worker file, which a desktop app
  // loaded from disk cannot always start. Drawing a page is quick enough.
  ;(globalThis as any).pdfjsWorker ??= await import('pdfjs-dist/build/pdf.worker.mjs')
  return pdfjs
}

export type PdfReader = Awaited<ReturnType<Awaited<ReturnType<typeof loadPdfjs>>['getDocument']>['promise']>

/** A PDF opened to be drawn. The reader takes the bytes it is given away: it is given a copy. */
export async function openPdf(bytes: Uint8Array): Promise<PdfReader> {
  const pdfjs = await loadPdfjs()
  return pdfjs.getDocument({ data: bytes.slice() }).promise
}

/** Lets go of a PDF opened, and of what the reader kept of it. */
export function closePdf(pdf: PdfReader): void {
  void pdf.loadingTask.destroy()
}

/**
 * A page of a PDF drawn on a canvas, as large as fits in `width` × `height` CSS pixels, sharp on
 * the screen it is shown on. Gives up quietly when `signal` aborts.
 */
export async function drawPdfPage(pdf: PdfReader, number: number, canvas: HTMLCanvasElement, width: number, height: number, signal?: AbortSignal): Promise<void> {
  const page = await pdf.getPage(number)
  if (signal?.aborted) return
  const sheet = page.getViewport({ scale: 1 })
  const fit = Math.min(width / sheet.width, height / sheet.height)
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  const viewport = page.getViewport({ scale: fit * ratio })
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))
  canvas.style.width = `${Math.round(viewport.width / ratio)}px`
  canvas.style.height = `${Math.round(viewport.height / ratio)}px`
  const context = canvas.getContext('2d')
  if (!context) return
  const task = page.render({ canvas, canvasContext: context, viewport })
  const stop = () => task.cancel()
  signal?.addEventListener('abort', stop)
  try {
    await task.promise
  } catch (error) {
    if (!signal?.aborted) throw error
  } finally {
    signal?.removeEventListener('abort', stop)
  }
}
