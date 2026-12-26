import { describe, expect, it } from 'vitest'
import { applyOps, createDocument } from '@opencalque/core'
import { readable } from './objectText'

describe('objects named by their ids in what a model writes', () => {
  const doc = applyOps(createDocument(), [{ op: 'add_node', node: { id: 'n_vkpzxsouo7', type: 'room', parent: 'page_1', layer: 'layer_1', x: 500, y: 500, name: 'Pièce 01' } } as never])

  it('says the name of an object of the drawing in place of its id, and drops the name a model wrote after it', () => {
    expect(readable("Furnish room n_vkpzxsouo7 ('Pièce 01') as a bedroom", doc)).toBe('Furnish room Pièce 01 as a bedroom')
    expect(readable('Furnish n_vkpzxsouo7.', doc)).toBe('Furnish Pièce 01.')
  })

  it('leaves alone a word that names nothing of the drawing', () => {
    expect(readable('Call n_nothing00 and keep snake_case words', doc)).toBe('Call n_nothing00 and keep snake_case words')
  })
})
