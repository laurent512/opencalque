import { crc32 as nodeCrc } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { crc32, fileNames, zip } from './zip'

/** The files of a .zip, read from its central directory as an unzipping program does. */
function unzip(bytes: Uint8Array): { name: string; bytes: Uint8Array; crc: number }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = bytes.length - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const files = []
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50)
    const size = view.getUint32(at + 20, true)
    const length = view.getUint16(at + 28, true)
    const local = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length))
    expect(view.getUint32(local, true)).toBe(0x04034b50)
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    files.push({ name, bytes: bytes.subarray(start, start + size), crc: view.getUint32(at + 16, true) })
    at += 46 + length
  }
  return files
}

describe('zip', () => {
  it('holds the files given, by their names, each with its checksum', () => {
    const encoder = new TextEncoder()
    const files = [
      { name: 'Maison - Rez-de-chaussée.pdf', bytes: encoder.encode('%PDF-1.4 one') },
      { name: '平面図.pdf', bytes: new Uint8Array(70000).map((_, i) => (i * 31) & 0xff) },
    ]
    const read = unzip(zip(files))
    expect(read.map((file) => file.name)).toEqual(files.map((file) => file.name))
    read.forEach((file, i) => {
      expect([...file.bytes]).toEqual([...files[i].bytes])
      expect(file.crc).toBe(nodeCrc(Buffer.from(files[i].bytes)))
    })
    expect(crc32(new Uint8Array())).toBe(0)
  })

  it('makes names fit to be files, and distinct', () => {
    expect(fileNames(['A/B: plan.pdf', 'Plan.pdf', 'plan.pdf'])).toEqual(['A-B- plan.pdf', 'Plan.pdf', 'plan (2).pdf'])
  })
})
