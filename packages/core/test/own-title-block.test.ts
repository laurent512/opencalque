import { describe, expect, it } from 'vitest'
import { applyOps, applyEdit, boundsOf, buildScene, componentPlacements, createDocument, drawingSettingsOps, dxfOps, fillFields, importComponents, ownTitleBlockOf, ownTitleBlockSize, parseDocument, Registry, replaceTitleBlockOps, serializeDocument, startTitleBlockOps, toDXF, toSVG, unusedComponents, useOwnTitleBlockOps, type Document, type NodeInput, type Op } from '../src'

const registry = new Registry()
const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as NodeInput })
// An A3 lying, at 1:50 unless said.
const sheet = (id: string, name: string, titleBlock: Record<string, unknown> | undefined = {}, scale = 50, x = 0): Op => add({ type: 'paper', id, name, x, y: 0, width: 420 * scale, height: 297 * scale, scale, ...(titleBlock ? { titleBlock } : {}) })
const prims = (doc: Document, id = 'sheet') => buildScene(doc, 'page_1', registry).find((item) => item.id === id)!.prims
const texts = (doc: Document, id = 'sheet') => prims(doc, id).flatMap((p) => (p.kind === 'text' ? [p.text] : []))
/** A drawing with a title block of its own: a box of 100 × 20 mm away from the origin, and the texts given. */
const own = (...says: string[]): Op[] => [
  { op: 'add_node', node: { type: 'component', id: 'block', name: 'Ours', titleBlock: true } as NodeInput },
  add({ parent: 'block', type: 'rect', x: 30, y: 40, width: 100, height: 20 }),
  ...says.map((text, i) => add({ parent: 'block', type: 'text', x: 32, y: 45 + i * 4, text, size: 3 })),
]

describe("a title block of the drawing's own", () => {
  it('stands in the bottom right corner inside the border, at its size on paper whatever the scale', () => {
    for (const scale of [20, 100]) {
      const doc = applyOps(createDocument('House'), [...own('{sheet}'), sheet('sheet', 'Plan', {}, scale)])
      const drawn = prims(doc).filter((p) => !p.backdrop)
      // The border, the box and the text: nothing of the block the app lays out.
      expect(drawn).toHaveLength(3)
      const box = boundsOf([drawn[1]])!
      expect([box.minX, box.minY, box.maxX, box.maxY].map((v) => Math.round(v / scale))).toEqual([310, 267, 410, 287])
    }
  })

  it('says the entries of each sheet, and the date typed for it, else today', () => {
    const doc = applyOps(createDocument('House'), [
      { op: 'set_document', info: { client: 'Ms Roy', author: 'KL' } },
      ...own('{project} {client} {author}', '{sheet} {scale} {format}', '{number}', '{date}'),
      sheet('sheet', 'Plan', { number: 'A-{page-number}', date: '2026-12-30', author: 'Zoé' }),
      sheet('other', 'Section', {}, 100, 60000),
    ])
    expect(texts(doc)).toEqual(['House Ms Roy Zoé', 'Plan 1:50 A3', 'A-1', '2026-12-30'])
    // A number not given leaves nothing, never its field.
    expect(texts(doc, 'other')).toEqual(['House Ms Roy KL', 'Section 1:100 A3', new Date().toLocaleDateString()])
  })

  it('lists the revisions a line each, and shows entries a sheet hides of the block the app lays out', () => {
    const doc = applyOps(createDocument('House'), [...own('{revisions}', '{page}'), sheet('sheet', 'Plan', { revisions: '1 | first\n2 | second', hide: ['page', 'revisions'] })])
    expect(texts(doc)).toEqual(['1 | first', '2 | second', 'Page 1'])
  })

  it('does not move with the length of its texts', () => {
    const at = (text: string) => boundsOf([prims(applyOps(createDocument('House'), [...own(text), sheet('sheet', 'Plan')])).filter((p) => !p.backdrop)[1]])
    expect(at('a very long text that runs well out of the box it was put in, and further still than that')).toEqual(at('a'))
  })

  it('is left out of a sheet without a title block, and of one too small for it, which keeps its border', () => {
    const none = applyOps(createDocument('House'), [...own('x'), add({ type: 'paper', id: 'sheet', x: 0, y: 0, width: 21000, height: 14850, scale: 50 })])
    expect(prims(none)).toHaveLength(1)
    const small = applyOps(createDocument('House'), [...own('x'), { op: 'add_node', node: { parent: 'block', type: 'rect', x: 0, y: 0, width: 401, height: 5 } as NodeInput }, sheet('sheet', 'Plan')])
    expect(prims(small).filter((p) => !p.backdrop)).toHaveLength(1)
  })

  it('is drawn on a sheet too small for the block the app lays out, when it fits there', () => {
    const narrow = { type: 'paper', id: 'sheet', x: 0, y: 0, width: 6250, height: 5000, scale: 50, titleBlock: {} }
    // 125 × 100 mm: the border and the box of 100 × 20 mm, where the app's own block draws nothing.
    expect(prims(applyOps(createDocument('House'), [...own(), add(narrow)])).filter((p) => !p.backdrop)).toHaveLength(2)
    expect(prims(applyOps(createDocument('House'), [add(narrow)])).filter((p) => !p.backdrop)).toHaveLength(0)
  })

  it('is put aside and back in use, the drawing keeping it', () => {
    const doc = applyOps(createDocument('House'), [...own('mine'), sheet('sheet', 'Plan')])
    const aside = applyOps(doc, [...useOwnTitleBlockOps(doc, false), ...drawingSettingsOps(doc, { titleBlock: { layout: 'strip' } })])
    expect(texts(aside)).toContain('Project')
    expect(texts(aside)).not.toContain('mine')
    expect(ownTitleBlockOf(aside)?.id).toBe('block')
    expect(useOwnTitleBlockOps(aside, false)).toEqual([])
    expect(texts(applyOps(aside, useOwnTitleBlockOps(aside, true)))).toEqual(['mine'])
  })

  it('starts from one that says every entry in the words given, 180 × 60 mm', () => {
    const doc = applyOps(createDocument('House'), [...startTitleBlockOps('Schriftfeld', { project: 'Projekt', number: 'Blatt-Nr.' }).ops, sheet('sheet', 'Plan', { number: '7' })])
    expect(ownTitleBlockSize(doc, registry)).toEqual({ width: 180, height: 60 })
    expect(texts(doc)).toEqual(expect.arrayContaining(['Projekt', 'House', 'Blatt-Nr.', '7', 'Plan', '1:50', 'A3']))
  })

  it('follows a change of what it holds on every sheet', () => {
    const doc = applyOps(createDocument('House'), [...own('before'), sheet('sheet', 'Plan'), sheet('other', 'Section', {}, 100, 60000)])
    prims(doc)
    const text = Object.values(doc.nodes).find((n) => n.type === 'text')!
    const next = applyEdit(doc, [{ op: 'update_node', id: text.id, patch: { text: 'after' } }], registry)
    const changed = 'doc' in next ? next.doc : next
    expect([texts(changed), texts(changed, 'other')]).toEqual([['after'], ['after']])
  })

  it('is taken from another drawing in place of the one there, and comes in as a plain component from a library', () => {
    const source = applyOps(createDocument('Office'), own('ours'))
    const doc = applyOps(createDocument('House'), [...startTitleBlockOps('Block', {}).ops, sheet('sheet', 'Plan')])
    const { ops, imported } = importComponents(doc, source, ['block'], { fresh: true })
    const taken = applyOps(doc, replaceTitleBlockOps(doc, ops, imported.block))
    expect(texts(taken)).toEqual(['ours'])
    expect(Object.values(taken.nodes).filter((n) => n.type === 'component')).toHaveLength(1)
    const library = applyOps(doc, ops)
    expect(library.nodes[imported.block]).not.toHaveProperty('titleBlock')
  })

  it('is taken from a DXF, its fields filled in', () => {
    const drawn = applyOps(createDocument('Block'), [add({ type: 'rect', x: 0, y: 0, width: 170, height: 40, style: { fill: 'none' } }), add({ type: 'text', x: 3, y: 10, text: '{sheet}', size: 4 })])
    const doc = applyOps(createDocument('House'), [{ op: 'add_node', node: { type: 'component', id: 'new' } as NodeInput }, sheet('sheet', 'Plan')])
    const { ops } = dxfOps(doc, 'new', toDXF(drawn, 'page_1', registry))
    const taken = applyOps(doc, replaceTitleBlockOps(doc, ops, 'new'))
    const size = ownTitleBlockSize(taken, registry)!
    expect([size.width, size.height].map(Math.round)).toEqual([170, 40])
    expect(texts(taken)).toEqual(['Plan'])
  })

  it('is no component to place nor to clear away, what it holds counting as shown', () => {
    const doc = applyOps(createDocument('House'), [{ op: 'add_node', node: { type: 'component', id: 'logo' } as NodeInput }, add({ parent: 'logo', type: 'rect', x: 0, y: 0, width: 5, height: 5 }), ...own(), add({ parent: 'block', type: 'instance', component: 'logo', x: 31, y: 41 })])
    expect(unusedComponents(doc)).toEqual([])
    expect(componentPlacements(doc).get('logo')).toBe(1)
  })

  it('is read back from a file, and is in the exports', () => {
    const doc = applyOps(createDocument('House'), [...own('{sheet} no. {number}'), sheet('sheet', 'Plan', { number: '7' })])
    const back = parseDocument(JSON.parse(serializeDocument(doc)))
    expect(ownTitleBlockOf(back)?.titleBlock).toBe(true)
    expect(toSVG(back, 'page_1', registry)).toContain('Plan no. 7')
  })

  it('leaves its fields as written anywhere else', () => {
    expect(fillFields('{number} {revisions}', createDocument('House'), 'page_1')).toBe('{number} {revisions}')
  })
})
