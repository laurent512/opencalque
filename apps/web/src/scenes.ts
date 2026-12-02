import { buildScene, type Document, type SceneItem } from '@opencalque/core'
import { registry, useExtensions } from './extensions'
import { useStore } from './store'
import { shadeVersion } from './shade'

/**
 * The scene of what is shown, built once for each state of the drawing and shared by everything on
 * screen that needs it: the canvas, which builds it (or brings it up to date from the last one,
 * `sceneAfterViewpoints`) and keeps it here (`keepScene`), the names of views, which go by what
 * covers them, and the frames of viewpoints. Each of them built it again for itself, three times a
 * step of a drag on a plan with views.
 *
 * While a gesture is under way (`settling`), what may wait keeps what it drew when the gesture
 * began (a sun's shade, `BuildOptions.settling`); a scene built then is kept apart from one built
 * after, for the same drawing, as the drawing the gesture ends with is the last one it showed. A
 * sun's shade is worked out by a worker (`shade.ts`), and the scene built again when it arrives.
 */
const kept = new WeakMap<Document['nodes'], Map<string, SceneItem[]>>()

/** Whether a gesture is under way: a drag, a value dragged in a field, a text being typed. */
export const settling = (): boolean => useStore.getState().base !== null

// A shade arrived from the worker since (`shade.ts`): built again, to show it.
const key = (scope: string) => `${scope} ${useExtensions.getState().version} ${shadeVersion()}${settling() ? ' settling' : ''}`

/** The last scene kept, which a scene built here is brought up to date from. */
let last: { doc: Document; scope: string; version: number; scene: SceneItem[] } | null = null

/** The scene of `scope` in `doc`, as kept, else built and kept. */
export function sceneOf(doc: Document, scope: string): SceneItem[] {
  let byScope = kept.get(doc.nodes)
  if (!byScope) kept.set(doc.nodes, (byScope = new Map()))
  let scene = byScope.get(key(scope))
  if (!scene) {
    const version = useExtensions.getState().version
    const previous = last && last.scope === scope && last.version === version ? { doc: last.doc, scene: last.scene } : undefined
    byScope.set(key(scope), (scene = buildScene(doc, scope, registry, previous, { settling: settling(), defer: true })))
    last = { doc, scope, version, scene }
  }
  return scene
}

/** The scene of `scope` in `doc` as already kept, if it is. */
export const keptScene = (doc: Document, scope: string): SceneItem[] | undefined => kept.get(doc.nodes)?.get(key(scope))

/** Keeps the scene the canvas made, for the rest of the screen to take. */
export function keepScene(doc: Document, scope: string, scene: SceneItem[]): void {
  let byScope = kept.get(doc.nodes)
  if (!byScope) kept.set(doc.nodes, (byScope = new Map()))
  byScope.set(key(scope), scene)
  last = { doc, scope, version: useExtensions.getState().version, scene }
}
