import { setShadeWorker, shadeArrived, type ShadeInput, type ShadeJob, type Sunlight } from '@opencalque/core'

/*
 * The sun's shade worked out by a worker (`shade.worker.ts`), away from the thread that draws: on a
 * plan of a thousand objects it is half a second of work, which turning a sun to another hour asks
 * for at every step of the drag, and letting go of anything that casts shade once (#66). Meanwhile
 * the sun shows the shade it showed last (`sunlightSoon`), and the scene is built again when the
 * new one arrives (`shadeVersion`, `onShadeArrived`).
 *
 * One job at a time, and of those asked for meanwhile only the latest waits: a sun turned faster
 * than its shade is worked out shows the hours it can, and the one it stops at. A job passed over
 * is given back (`shadeArrived(job, false)`) so that it may be asked for again. Where there is no
 * worker, or it fails, the shade is worked out at once, as before.
 */

let version = 0
const listeners = new Set<() => void>()

/** Changed each time a shade arrives: the scene is built again then (`scenes.ts`, the canvas). */
export const shadeVersion = (): number => version

/** Calls `listener` each time a shade arrives; returns what stops it. */
export function onShadeArrived(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Says on the page where shades are worked out, `worker` or `here`, for the tests that start the app. */
const where = (how: 'worker' | 'here') => void (document.documentElement.dataset.shade = how)

function arrived(): void {
  version++
  for (const listener of listeners) listener()
}

/** Starts the worker and hands the core's shades to it (`setShadeWorker`). Once, at the start of the editor. */
export function startShadeWorker(): void {
  if (typeof Worker === 'undefined') return
  let worker: Worker
  try {
    worker = new Worker(new URL('./shade.worker.ts', import.meta.url), { type: 'module' })
  } catch (error) {
    console.warn('The shade of the sun is worked out without a worker:', error)
    return where('here')
  }
  let current: ShadeJob | null = null
  let next: ShadeJob | null = null
  // What the worker holds: an input goes to it only when it is not that one.
  let held: ShadeInput | null = null
  const send = (job: ShadeJob) => {
    current = job
    worker.postMessage({ input: job.input === held ? undefined : job.input, towards: job.towards, altitude: job.altitude })
    held = job.input
  }
  const fail = (why: unknown) => {
    console.warn('The shade of the sun is worked out without a worker:', why)
    where('here')
    setShadeWorker(null)
    worker.terminate()
    for (const job of [current, next]) if (job) shadeArrived(job, false)
    current = next = null
    // Drawn again, now worked out at once.
    arrived()
  }
  worker.onmessage = (event: MessageEvent<{ light?: Sunlight; failed?: string }>) => {
    const job = current
    if (!job) return
    if (event.data.failed !== undefined || !event.data.light) return fail(event.data.failed)
    where('worker')
    current = null
    shadeArrived(job, event.data.light)
    if (next) {
      const waiting = next
      next = null
      send(waiting)
    }
    arrived()
  }
  worker.onerror = (event) => fail(event.message || 'it could not be started')
  worker.onmessageerror = () => fail('a message could not be read')
  setShadeWorker({
    work: (job) => {
      if (!current) return send(job)
      if (next) shadeArrived(next, false)
      next = job
    },
  })
}
