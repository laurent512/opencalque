import type { Picture } from './types'

/*
 * The pictures of stored conversations, kept in the browser's IndexedDB (the desktop app has the
 * same): a conversation's history in localStorage holds a reference to each picture instead of its
 * base64, so that pictures a model was shown stay readable when the conversation is reopened or the
 * app restarts, without filling the small localStorage quota. Where the browser keeps no database
 * (some private windows), saving does nothing and a picture that cannot be read again becomes a
 * note (`PICTURE_GONE`).
 */

const DATABASE = 'opencalque-pictures'
const STORE = 'pictures'

interface Stored {
  id: string
  owner: string
  mime: string
  data: string
}

let opening: Promise<IDBDatabase | null> | null = null

function database(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open(DATABASE, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opening
}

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

/** The ids already written this run, so that a picture is not stored again each time a conversation is saved. */
const written = new Set<string>()

/** Keeps a picture for a conversation, under `id`; the write goes on in the background. */
export function putPicture(id: string, owner: string, picture: Picture): void {
  if (written.has(id)) return
  written.add(id)
  const record: Stored = { id, owner, mime: picture.mime, data: picture.data }
  void run('readwrite', (store) => store.put(record)).then((done) => {
    if (done === null) written.delete(id)
  })
}

/** A picture kept under `id`, or null when it was never kept or the browser can no longer read it. */
export async function getPicture(id: string): Promise<Picture | null> {
  const record = (await run('readonly', (store) => store.get(id))) as Stored | undefined
  return record ? { mime: record.mime, data: record.data } : null
}

/** Forgets the pictures of the conversations no longer kept (`keep` holds the ids of those kept). */
export function prunePictures(keep: ReadonlySet<string>): void {
  void (async () => {
    const ids = (await run('readonly', (store) => store.getAllKeys())) as IDBValidKey[] | null
    if (!ids) return
    for (const key of ids) {
      const id = String(key)
      const owner = id.slice(0, id.lastIndexOf(':'))
      if (!keep.has(owner)) {
        written.delete(id)
        await run('readwrite', (store) => store.delete(key))
      }
    }
  })()
}
