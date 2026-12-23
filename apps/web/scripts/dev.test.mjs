import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { takeNote } from './dev.mjs'

describe('the note a dev server is started with', () => {
  const from = resolve('/work')
  it('is taken out of the arguments, from where the command was typed', () => {
    expect(takeNote(['--port', '7135', '--note', 'try.md', '--strictPort'], from)).toEqual({ args: ['--port', '7135', '--strictPort'], note: resolve(from, 'try.md') })
    expect(takeNote(['--note=notes/try.md', '--port', '7135'], from)).toEqual({ args: ['--port', '7135'], note: resolve(from, 'notes/try.md') })
    expect(takeNote(['--note', resolve('/elsewhere/try.md')], from).note).toBe(resolve('/elsewhere/try.md'))
  })
  it('is none without --note, or with no file after it, the rest left as it was', () => {
    expect(takeNote(['--port', '7135'], from)).toEqual({ args: ['--port', '7135'], note: null })
    expect(takeNote(['--port', '7135', '--note'], from)).toEqual({ args: ['--port', '7135'], note: null })
    expect(takeNote(['--note', '--port', '7135'], from)).toEqual({ args: ['--port', '7135'], note: null })
  })
})
