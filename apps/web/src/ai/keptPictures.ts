import { pictureKey, type Picture } from './types'

/**
 * The pictures the person attached to messages of the Assistant, kept apart from the stored
 * conversations, which name them by their key (`pictureRef`): local storage, where conversations
 * are, holds a few megabytes for the whole app, and a picture takes up to one. They are kept in
 * IndexedDB, in the browser as in the desktop app, and in memory for this run, so that a session
 * made again (another model, another effort, a conversation reopened, the app started again) is
 * handed them back and the model still sees what it was shown (#139).
 */

const DATABASE = 'opencalque-pictures'
const STORE = 'pictures'
/** Pictures no conversation names are forgotten once this old: another window may be about to store the one that names it. */
const SPARE = 24 * 60 * 60 * 1000

interface Kept extends Picture {
  key: string
  /** When it was kept, in ms since 1970. */
  at: number
}

/** This run's pictures, by key: those attached, and those read back for a conversation reopened. */
const memory = new Map<string, Picture>()

let opening: Promise<IDBDatabase | null> | null = null

/** The database, or null where there is none (some private windows, the tests): pictures are then kept for this run only. */
function database(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null)
      const request = indexedDB.open(DATABASE, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' }).createIndex('at', 'at')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opening
}

/** Runs one request on the store; null when there is no database or the request fails. */
async function run<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await database()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const request = act(db.transaction(STORE, mode).objectStore(STORE))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

/** Keeps pictures sent to a model, under the keys the conversation will name them by. */
export function keepPictures(pictures: Picture[]): void {
  for (const { mime, data } of pictures) {
    const key = pictureKey({ mime, data })
    if (memory.has(key)) continue
    memory.set(key, { mime, data })
    void run('readwrite', (store) => store.put({ key, mime, data, at: Date.now() } satisfies Kept))
  }
}

/** A picture kept, by its key, if it is in memory (`loadPictures` brings back those of a conversation reopened). */
export const keptPicture = (key: string): Picture | undefined => memory.get(key)

/** Reads back into memory the pictures named by these keys that are not there yet. */
export async function loadPictures(keys: string[]): Promise<void> {
  const missing = keys.filter((key) => !memory.has(key))
  await Promise.all(
    missing.map(async (key) => {
      const kept = (await run('readonly', (store) => store.get(key))) as Kept | undefined | null
      if (kept && typeof kept.data === 'string') memory.set(key, { mime: kept.mime, data: kept.data })
    }),
  )
}

/** Forgets the pictures kept that no stored conversation names, but those kept lately. */
export async function forgetPicturesBut(named: Set<string>): Promise<void> {
  const old = ((await run('readonly', (store) => store.index('at').getAllKeys(IDBKeyRange.upperBound(Date.now() - SPARE)))) ?? []) as string[]
  for (const key of old) if (!named.has(key)) await run('readwrite', (store) => store.delete(key))
}
