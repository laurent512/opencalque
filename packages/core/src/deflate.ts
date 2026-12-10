/**
 * Compresses bytes with "deflate", wrapped as zlib wraps it, with no library and nothing from a
 * browser, so that a PDF is written compressed wherever the model runs (`FlateDecode`). Repeats are
 * found within the last 32 KB and written with the fixed codes deflate defines: nowhere near the
 * smallest a compressor can do, but drawing commands and the pixels of a view shrink several times.
 * `inflate` (`png.ts`) undoes it.
 */

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]

const WINDOW = 32768
const MIN_MATCH = 3
const MAX_MATCH = 258
/** How many earlier places with the same three bytes are tried for each repeat: more finds longer ones, slower. */
const CHAIN = 48
const HASH_BITS = 15

/** A code's bits in the order deflate writes them: Huffman codes go first bit first into a stream read from the low bit. */
function reversed(code: number, length: number): number {
  let out = 0
  for (let i = 0; i < length; i++) out = (out << 1) | ((code >> i) & 1)
  return out
}

/** The fixed code of each literal or length symbol (0 to 287), and its length in bits. */
const LITERALS = (() => {
  const codes = new Uint16Array(288)
  const lengths = new Uint8Array(288)
  for (let s = 0; s < 288; s++) {
    const [code, length] = s < 144 ? [0x30 + s, 8] : s < 256 ? [0x190 + s - 144, 9] : s < 280 ? [s - 256, 7] : [0xc0 + s - 280, 8]
    codes[s] = reversed(code, length)
    lengths[s] = length
  }
  return { codes, lengths }
})()

/** For each length of a repeat (3 to 258), the index of its symbol among the lengths. */
const LENGTH_INDEX = (() => {
  const index = new Uint8Array(MAX_MATCH + 1)
  for (let i = 0; i < LENGTH_BASE.length; i++) for (let length = LENGTH_BASE[i]; length < (LENGTH_BASE[i + 1] ?? MAX_MATCH + 1); length++) index[length] = i
  // 258 has a symbol of its own, though 284 reaches it too.
  index[MAX_MATCH] = LENGTH_BASE.length - 1
  return index
})()

const DIST_CODES = Uint8Array.from({ length: 30 }, (_, i) => reversed(i, 5))

function distanceIndex(distance: number): number {
  let low = 0
  let high = DIST_BASE.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (DIST_BASE[middle] <= distance) low = middle
    else high = middle - 1
  }
  return low
}

function adler32(data: Uint8Array): number {
  let a = 1
  let b = 0
  // Summed in runs short enough that b stays a safe integer before it is reduced.
  for (let i = 0; i < data.length; ) {
    const end = Math.min(data.length, i + 5552)
    for (; i < end; i++) {
      a += data[i]
      b += a
    }
    a %= 65521
    b %= 65521
  }
  return ((b << 16) | a) >>> 0
}

/** `data` compressed with deflate, behind a zlib header and followed by its checksum. */
export function deflate(data: Uint8Array): Uint8Array {
  let out = new Uint8Array(Math.max(64, (data.length >> 1) + 16))
  let at = 0
  let held = 0
  let bits = 0
  const room = (more: number) => {
    if (at + more <= out.length) return
    const grown = new Uint8Array(Math.max(out.length * 2, at + more))
    grown.set(out.subarray(0, at))
    out = grown
  }
  const put = (value: number, count: number) => {
    held |= value << bits
    bits += count
    while (bits >= 8) {
      room(1)
      out[at++] = held & 0xff
      held >>>= 8
      bits -= 8
    }
  }
  const literal = (symbol: number) => put(LITERALS.codes[symbol], LITERALS.lengths[symbol])

  // zlib's header: deflate with a 32 KB window, no dictionary, a check that makes it divisible by 31.
  out[at++] = 0x78
  out[at++] = 0x01
  // One last block, of fixed codes.
  put(1, 1)
  put(1, 2)

  const head = new Int32Array(1 << HASH_BITS).fill(-1)
  const previous = new Int32Array(WINDOW)
  const hash = (i: number) => (((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]) * 2654435761) >>> (32 - HASH_BITS)
  const insert = (i: number) => {
    if (i + MIN_MATCH > data.length) return
    const h = hash(i)
    previous[i & (WINDOW - 1)] = head[h]
    head[h] = i
  }

  let i = 0
  while (i < data.length) {
    let best = 0
    let distance = 0
    if (i + MIN_MATCH <= data.length) {
      const limit = Math.min(MAX_MATCH, data.length - i)
      let candidate = head[hash(i)]
      for (let tries = CHAIN; candidate >= 0 && i - candidate <= WINDOW && tries > 0; tries--) {
        // Quick look at the byte past the best so far before comparing the whole run.
        if (data[candidate + best] === data[i + best]) {
          let length = 0
          while (length < limit && data[candidate + length] === data[i + length]) length++
          if (length > best) {
            best = length
            distance = i - candidate
            if (length === limit) break
          }
        }
        const next = previous[candidate & (WINDOW - 1)]
        // A slot written over by a later place points forward: the chain ends there.
        if (next >= candidate) break
        candidate = next
      }
    }
    if (best >= MIN_MATCH) {
      const l = LENGTH_INDEX[best]
      literal(257 + l)
      if (LENGTH_EXTRA[l]) put(best - LENGTH_BASE[l], LENGTH_EXTRA[l])
      const d = distanceIndex(distance)
      put(DIST_CODES[d], 5)
      if (DIST_EXTRA[d]) put(distance - DIST_BASE[d], DIST_EXTRA[d])
      for (const end = i + best; i < end; i++) insert(i)
    } else {
      literal(data[i])
      insert(i)
      i++
    }
  }
  literal(256)
  if (bits > 0) put(0, 8 - bits)

  room(4)
  const sum = adler32(data)
  out[at++] = sum >>> 24
  out[at++] = (sum >>> 16) & 0xff
  out[at++] = (sum >>> 8) & 0xff
  out[at++] = sum & 0xff
  return out.slice(0, at)
}
