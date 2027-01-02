import { buildScene, createDocument, type NodeInput, type NodeOf } from '@opencalque/core'
import { describe, expect, it, vi } from 'vitest'
import { loadExtensions, registry } from '../extensions'
import { setPrefs } from '../prefs'
import { apply, loadDocument, setTool, useStore } from '../store'
import { flipSide } from '../actions'
import { chooseWay, doorWays } from './doorWays'
import { MOVES } from './gestures'
import type { Canvas, Shown } from './runtime'

vi.mock('../platform', () => ({ platform: {} }))
loadExtensions()
const door = registry.parametric.get('arch.door')!
const none = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false } as never

/** The door being placed, shown on a wall from `a` to `b` with the pointer at `at`: its turn, hinge and side. */
function placed(a: [number, number], b: [number, number], at: [number, number], choose: () => void) {
  setPrefs({ snapToGrid: true, snapToObjects: true })
  loadDocument(createDocument('Test'), null)
  useStore.setState({ view: { x: 0, y: 0, zoom: 1 } })
  const parent = useStore.getState().scope
  apply([{ op: 'add_node', node: { id: 'w', type: 'wall', parent, layer: 'layer_1', a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200 } as NodeInput }])
  setTool('place', { type: 'parametric', kind: 'arch.door' })
  choose()
  const s = useStore.getState()
  const scene = buildScene(s.doc, s.scope, registry)
  const c = { gesture: { kind: 'idle' }, placed: 'new', handles: [], snappable: scene, titles: [], frames: [], scene, tracked: { tool: 'place', points: [], lines: [], resting: null }, setGripCursor: () => {}, setOverlay: () => {} } as unknown as Canvas
  const world = { x: at[0], y: at[1] }
  MOVES.idle(c, { kind: 'idle' }, none, world, world, {} as Shown)
  const node = useStore.getState().doc.nodes.new as NodeOf<'parametric'>
  const props = registry.resolveProps(door, node.props)
  return { turn: node.rotation ?? 0, hinge: props.hinge, flip: props.flip }
}

describe('the ways a door can open', () => {
  it('are four for a single door, two for a double one, and none where nothing would change', () => {
    expect(doorWays(door, {})).toEqual([{ hinge: 'Left', flip: false }, { hinge: 'Right', flip: false }, { hinge: 'Left', flip: true }, { hinge: 'Right', flip: true }])
    expect(doorWays(door, { type: 'Double' })).toEqual([{ flip: false }, { flip: true }])
    expect(doorWays({ ...door, build: () => [] }, {})).toEqual([])
  })
  it('follow the side of the wall the pointer is on until one is chosen', () => {
    expect(placed([0, 0], [6000, 0], [2000, 90], () => {}).turn).toBe(0)
    expect(placed([0, 0], [6000, 0], [2000, -90], () => {}).turn).toBe(180)
  })
  it('stay as chosen on either side of a wall, drawn either way', () => {
    const way = () => chooseWay({ hinge: 'Right', flip: true })
    for (const [a, b] of [[[0, 0], [6000, 0]], [[6000, 0], [0, 0]]] as [number, number][][])
      for (const y of [90, -90]) expect(placed(a, b, [2000, y], way)).toEqual({ turn: 0, hinge: 'Right', flip: true })
    for (const [a, b] of [[[0, 0], [0, 6000]], [[0, 6000], [0, 0]]] as [number, number][][])
      for (const x of [90, -90]) expect(placed(a, b, [x, 2000], way)).toEqual({ turn: 90, hinge: 'Right', flip: true })
  })
  it('go back to the pointer, and are forgotten with another tool', () => {
    expect(placed([0, 0], [6000, 0], [2000, -90], () => (chooseWay({ hinge: 'Left', flip: true }), chooseWay(null)))).toEqual({ turn: 180, hinge: 'Left', flip: false })
    chooseWay({ hinge: 'Left', flip: true })
    setTool('select')
    expect(useStore.getState().placingKept).toBe(false)
  })
  it('change hinge with Shift+Space as before', () => {
    expect(placed([0, 0], [6000, 0], [2000, -90], () => (chooseWay({ hinge: 'Left', flip: true }), flipSide()))).toEqual({ turn: 0, hinge: 'Right', flip: true })
  })
})
