import { PICTURE_GONE, type Picture } from './types'

/*
 * The pictures inside a stored conversation history, in the wire format of the providers: while
 * the history is compacted for storage, each picture is kept in `pictureStore` and a reference
 * stands in its place; when the history is handed to a session again, the references are put back
 * as the pictures (one that cannot be found becomes a note). A provider's history is plain JSON; a
 * picture is either an OpenAI-compatible `image_url` part or an Anthropic `image` block.
 */

import { putPicture } from './pictureStore'

const REF = 'opencalque-picture:'

/**
 * A stable id for a picture of a conversation, from its content: the same picture keeps the same
 * id through every save, so a conversation saved again does not store its pictures twice.
 */
export function pictureKey(owner: string, picture: Picture): string {
  const text = `${picture.mime}\n${picture.data}`
  // FNV-1a, 32 bits, and the length: enough to tell pictures apart.
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `${owner}:${(hash >>> 0).toString(36)}-${text.length.toString(36)}`
}

/**
 * What stands in the place of a picture while a history is stored: a reference to it, the picture
 * itself kept in `pictureStore` under the conversation's id. Given to `snapshot({ picture })`.
 */
export function withPictureRef(owner: string, picture: Picture, part: Record<string, unknown>): unknown {
  const id = pictureKey(owner, picture)
  putPicture(id, owner, picture)
  const ref = REF + id
  if (part.type === 'image_url' && part.image_url && typeof part.image_url === 'object') return { ...part, image_url: { ...(part.image_url as object), url: ref } }
  if (part.type === 'image' && part.source && typeof part.source === 'object') return { ...part, source: { ...(part.source as object), data: ref } }
  return { type: 'text', text: PICTURE_GONE }
}

/** Whether `history` holds a picture reference (to know whether restoring it may need the store). */
export function hasPictureRefs(history: unknown): boolean {
  if (Array.isArray(history)) return history.some(hasPictureRefs)
  if (!history || typeof history !== 'object') return false
  return refOf(history as Record<string, any>) !== null || Object.values(history as Record<string, unknown>).some(hasPictureRefs)
}

/** Puts the pictures back in place of their references; one that cannot be found becomes a note. */
export async function internalizePictures(history: unknown, lookup: (id: string) => Promise<Picture | null>): Promise<unknown> {
  if (Array.isArray(history)) return Promise.all(history.map((item) => internalizePictures(item, lookup)))
  if (!history || typeof history !== 'object') return history
  const part = history as Record<string, any>
  const ref = refOf(part)
  if (ref) {
    const picture = await lookup(ref)
    return picture ? pictureWith(part, picture) : { type: 'text', text: PICTURE_GONE }
  }
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(part)) out[key] = (await internalizePictures(child, lookup)) as unknown
  return out
}

/** The same part with its reference replaced by the picture's data. */
function pictureWith(part: Record<string, any>, picture: Picture): Record<string, any> {
  if (part.type === 'image_url') return { ...part, image_url: { ...part.image_url, url: `data:${picture.mime};base64,${picture.data}` } }
  if (part.type === 'image') return { ...part, source: { ...part.source, media_type: picture.mime, data: picture.data } }
  return { type: 'text', text: PICTURE_GONE }
}

/** The id a reference in `part` names, or null when the part holds no reference. */
function refOf(part: Record<string, any>): string | null {
  if (part.type === 'image_url' && typeof part.image_url?.url === 'string' && part.image_url.url.startsWith(REF)) return part.image_url.url.slice(REF.length)
  if (part.type === 'image' && part.source?.type === 'base64' && typeof part.source.data === 'string' && part.source.data.startsWith(REF)) return part.source.data.slice(REF.length)
  return null
}
