/*
 * Files handed over together, in one .zip: the sheets of a PDF exported one file each, the sheets
 * of a drawing as pictures. They are stored as they are, not compressed again: a PDF and a PNG are
 * compressed already. Names are UTF-8, as the zip format allows (bit 11).
 */

const TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Names made distinct, each a file name: what a file name cannot hold replaced, a number added to one already taken. */
export function fileNames(names: string[]): string[] {
  const taken = new Set<string>()
  return names.map((name) => {
    const clean = name.replace(/[\/:*?"<>|\u0000-\u001f]/g, '-').trim() || 'file'
    const dot = clean.lastIndexOf('.')
    const [stem, extension] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, '']
    let unique = clean
    for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = `${stem} (${n})${extension}`
    taken.add(unique.toLowerCase())
    return unique
  })
}

/** A .zip of these files, by name, stored as they are; dated now. */
export function zip(files: { name: string; bytes: Uint8Array }[], date = new Date()): Uint8Array {
  const encoder = new TextEncoder()
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)
  const day = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const file of files) {
    const name = encoder.encode(file.name)
    const crc = crc32(file.bytes)
    // What the local header and the central directory share, from the version needed on.
    const common = (view: DataView, at: number) => {
      view.setUint16(at, 20, true)
      view.setUint16(at + 2, 0x0800, true)
      view.setUint16(at + 4, 0, true)
      view.setUint16(at + 6, time, true)
      view.setUint16(at + 8, day, true)
      view.setUint32(at + 10, crc, true)
      view.setUint32(at + 14, file.bytes.length, true)
      view.setUint32(at + 18, file.bytes.length, true)
      view.setUint16(at + 22, name.length, true)
      view.setUint16(at + 24, 0, true)
    }
    const local = new Uint8Array(30 + name.length)
    const head = new DataView(local.buffer)
    head.setUint32(0, 0x04034b50, true)
    common(head, 4)
    local.set(name, 30)
    const entry = new Uint8Array(46 + name.length)
    const record = new DataView(entry.buffer)
    record.setUint32(0, 0x02014b50, true)
    record.setUint16(4, 20, true)
    common(record, 6)
    // Comment length, disk, attributes: none; then where its local header is.
    record.setUint32(42, offset, true)
    entry.set(name, 46)
    parts.push(local, file.bytes)
    central.push(entry)
    offset += local.length + file.bytes.length
  }
  const size = central.reduce((sum, entry) => sum + entry.length, 0)
  const end = new Uint8Array(22)
  const tail = new DataView(end.buffer)
  tail.setUint32(0, 0x06054b50, true)
  tail.setUint16(8, files.length, true)
  tail.setUint16(10, files.length, true)
  tail.setUint32(12, size, true)
  tail.setUint32(16, offset, true)
  const out = new Uint8Array(offset + size + end.length)
  let at = 0
  for (const part of [...parts, ...central, end]) {
    out.set(part, at)
    at += part.length
  }
  return out
}
