import type { Node } from '@opencalque/core'
import { describe, expect, it, vi } from 'vitest'
import { fieldOffered } from './fields'

vi.mock('../../platform', () => ({ platform: {} }))
const inside = (more: Record<string, unknown>) => ({ id: 'c', type: 'component', parent: null, order: 'a0', ...more }) as Node
const offered = (where: Node | undefined) => ['project', 'sheet', 'number', 'revisions', 'width'].filter((field) => fieldOffered(field, where))

describe('the fields offered for a text', () => {
  it('are those that say something where the text is', () => {
    expect(offered(undefined)).toEqual(['project'])
    expect(offered(inside({}))).toEqual(['project', 'width'])
    expect(offered(inside({ sheet: { width: 420, height: 297 } }))).toEqual(['project', 'sheet', 'width'])
    // The drawing's own title block, kept aside or in use: what is typed for each sheet too, and nothing of a tag.
    for (const titleBlock of [true, false]) expect(offered(inside({ titleBlock }))).toEqual(['project', 'sheet', 'number', 'revisions'])
  })
})
