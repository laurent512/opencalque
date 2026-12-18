import { describe, expect, it } from 'vitest'
import type { ParamDef } from '@opencalque/core'
import { standardRegistry } from '../src'

/*
 * Sub-properties (the owner's choice): a parameter that means something only with some values of
 * another (a lintel's box sizes under Boxed in, a door's hinge under its type) says so with `under`,
 * and Properties sets it in under that one, a thin line down its left (`nested` in fields.ts). A
 * parameter whose `shown` reads another must name it, or be written below with why it is not one.
 */

/** Parameters shown only with some values of another, which are not set in under it, by why. */
const NOT_UNDER: Record<string, string[]> = {
  // The sizes of its shape: in the row of sizes (W, D, H) with the others, not under the shape.
  'sizes of its shape': ['arch.column width', 'arch.column depth', 'arch.column diameter', 'arch.banquette height'],
}
const excused = new Set(Object.values(NOT_UNDER).flat())

/** The parameters `shown` reads, in the order it reads them, given every value at its default. */
function readBy(param: ParamDef, defaults: Record<string, unknown>): string[] {
  const read: string[] = []
  const props = new Proxy(defaults, {
    get: (target, key) => {
      if (typeof key === 'string' && !read.includes(key)) read.push(key)
      return target[key as string]
    },
  })
  param.shown!(props)
  return read
}

describe('sub-properties', () => {
  const registry = standardRegistry()
  it('says which parameter each one shown only with some values of another is under', () => {
    const missing: string[] = []
    for (const kind of registry.parametric.values()) {
      const defaults = registry.resolveProps(kind, {})
      for (const param of kind.params) {
        if (!param.shown || param.type === 'list') continue
        // The parameters it hangs on that are listed (not one always hidden: a base unit's worktop, read through its top).
        const listed = kind.params.filter((p) => p.key !== param.key && !(p.shown && p.shown(defaults) === false && readBy(p, defaults).length === 0)).map((p) => p.key)
        const read = readBy(param, defaults).filter((key) => listed.includes(key))
        // Hidden always (a label's position, kept for the drawing), or hanging on nothing listed.
        if (read.length === 0) continue
        const name = `${kind.kind} ${param.key}`
        if (excused.has(name)) continue
        if (!param.under || !read.includes(param.under)) missing.push(`${name}: under '${read[0]}'`)
      }
    }
    expect(missing).toEqual([])
  })
})
