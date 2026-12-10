import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { deflate } from '../src/deflate'
import { inflate } from '../src/png'

/** Bytes that look like nothing: the same each run, so a failure can be found again. */
function noise(length: number, seed = 7): Uint8Array {
  const out = new Uint8Array(length)
  let state = seed
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0
    out[i] = state >>> 24
  }
  return out
}

const text = (value: string) => new TextEncoder().encode(value)

describe('deflate', () => {
  const samples: [string, Uint8Array][] = [
    ['nothing', new Uint8Array(0)],
    ['one byte', Uint8Array.of(42)],
    ['drawing commands', text(Array.from({ length: 2000 }, (_, i) => `q 0 0 0 RG 0.283 w ${i % 97}.5 ${(i * 7) % 311}.25 m ${i % 13} 4 l S Q`).join('\n'))],
    ['a run of one byte, longer than a repeat can be', new Uint8Array(100_000).fill(255)],
    ['noise, which does not compress', noise(70_000)],
    ['repeats further apart than the window reaches', (() => {
      const block = noise(40_000, 3)
      const out = new Uint8Array(block.length * 3)
      for (let i = 0; i < 3; i++) out.set(block, i * block.length)
      return out
    })()],
  ]

  it.each(samples)('gives back what it was given: %s', (_, data) => {
    const packed = deflate(data)
    // Read back by zlib itself, which also checks the header and the checksum, and by the PNG reader.
    expect(new Uint8Array(inflateSync(packed))).toEqual(data)
    expect(inflate(packed, data.length)).toEqual(data)
  })

  it('makes drawing commands and flat pixels several times smaller', () => {
    const commands = samples[2][1]
    expect(deflate(commands).length).toBeLessThan(commands.length / 4)
    expect(deflate(samples[3][1]).length).toBeLessThan(1000)
    // Noise grows by an eighth at most: its bytes take 8 or 9 bits each.
    expect(deflate(samples[4][1]).length).toBeLessThan(samples[4][1].length * 1.13)
  })
})
