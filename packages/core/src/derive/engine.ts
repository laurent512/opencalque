import { childrenOf, isContainer, leavesOf, rootOf } from '../document'
import { boundsTouch, type Bounds } from '../geometry'
import { count, profiling, span } from '../perf'
import type { Document, Node } from '../schema'
import { equalValues } from './equal'
import { footprintOf } from './footprint'

/*
 * What is worked out from the drawing, kept, and worked out again only when something it read has
 * changed (docs/INCREMENTAL.md). A query is a pure function of a reader and a key; the reader writes
 * down what it read. Each state of the drawing set on the database is a revision, and says what
 * changed in it; a result kept is checked against that when it is next asked for, the queries it
 * asked for first. A result worked out again that is equal to the one before is kept as it was, so
 * that nothing worked out from it is worked out again. This is the engine of Salsa (rust-analyzer),
 * so that a core in Rust could use Salsa as it is: reads are calls, changes are revisions, keys and
 * results are values.
 */

/** A part of the drawing other than its objects. */
export type Part = Exclude<keyof Document, 'nodes'>

/** How a query reads the drawing: everything it reads through here is what it depends on. */
export interface Reader<E = unknown> {
  /** What the database was made with and never changes (the registry of kinds). */
  readonly env: E
  /** An object of the drawing, or undefined when there is none of that id. */
  node(id: string): Node | undefined
  /** The ids of what a page, a group, a component or a view holds, bottom to top; null for the pages and components themselves. */
  childIds(parent: string | null): readonly string[]
  /** A part of the drawing other than its objects: its layers, materials, settings… */
  part<P extends Part>(key: P): Document[P]
  /**
   * The ids of what is drawn on a page or in a component, groups opened up, whose footprint
   * (`footprintOf`) meets `box`, in the order of the drawing. What is read of each is read with `node`.
   */
  region(root: string, box: Bounds): readonly string[]
  /** Another query's result. */
  get<K, V>(query: Query<K, V, E>, key: K): V
  /** The whole drawing, for code not yet moved to the reader: what reads it is worked out again after any change. */
  document(): Document
}

export interface Query<K, V, E = unknown> {
  /** What it works out, in words, as the performance monitor shows it: `derive: <name>`. */
  readonly name: string
  readonly compute: (reader: Reader<E>, key: K) => V
  /** Whether two of its results are the same; the same value by default (`equalValues`). */
  readonly equal: (a: V, b: V) => boolean
  /** Its key as a string, which tells two keys apart; the key itself for a string, else its JSON. */
  readonly keyOf: (key: K) => string
}

/** A query: `compute` must read the drawing only through its reader, and give a value. */
export function query<K, V, E = unknown>(name: string, compute: (reader: Reader<E>, key: K) => V, options: { equal?: (a: V, b: V) => boolean; keyOf?: (key: K) => string } = {}): Query<K, V, E> {
  return { name, compute, equal: options.equal ?? equalValues, keyOf: options.keyOf ?? ((key: K) => (typeof key === 'string' ? key : JSON.stringify(key))) }
}

export interface DatabaseOptions<E> {
  env: E
  /** Where an object stands on its page; `footprintOf` unless said. */
  footprint?: (node: Node) => Bounds | null
  /**
   * Each result given is compared with the same query worked out from nothing, and a difference
   * throws, naming the query and its key: a read that went round the reader. For tests and for
   * development; it costs a second database.
   */
  check?: boolean
}

type Dep =
  | { kind: 'node'; id: string }
  | { kind: 'children'; parent: string }
  | { kind: 'part'; key: Part }
  | { kind: 'region'; root: string; box: Bounds }
  | { kind: 'query'; query: Query<unknown, unknown, unknown>; key: unknown; memo: string }
  | { kind: 'anything' }

interface Memo {
  query: Query<unknown, unknown, unknown>
  key: unknown
  value: unknown
  /** The revision it was last found good at. */
  verifiedAt: number
  /** The revision its value last changed at; a result equal to the one before keeps it. */
  changedAt: number
  deps: Dep[]
  /** Being worked out: asked for again then is a cycle. */
  computing: boolean
}

/** Where an object stood or stands on a page, at the revision it changed. */
interface Moved {
  revision: number
  root: string
  box: Bounds | null
}

/** The changes of places kept: past that many, those of the oldest revisions are let go, and a result checked before them is worked out again. */
const MOVES_KEPT = 50_000
const ROOTS = '\u0000'

export class Database<E = unknown> {
  private doc: Document
  private revision = 1
  private readonly memos = new Map<string, Memo>()
  /** The revision each object, list of children and part last changed at; none is 0. */
  private readonly nodeChanged = new Map<string, number>()
  private readonly childrenChanged = new Map<string, number>()
  private readonly partChanged = new Map<string, number>()
  private lastChange = 0
  private moves: Moved[] = []
  /** The oldest revision whose changes of place are all still in `moves`. */
  private movesFrom = 1
  private readonly footprint: (node: Node) => Bounds | null
  private readonly env: E
  private readonly checking: boolean
  /** The same drawing with nothing kept, which `check` compares with; made again at each revision. */
  private fresh: Database<E> | null = null

  constructor(doc: Document, options: DatabaseOptions<E>) {
    this.doc = doc
    this.env = options.env
    this.footprint = options.footprint ?? footprintOf
    this.checking = options.check ?? false
  }

  /** The drawing as it is now. */
  get current(): Document {
    return this.doc
  }

  get currentRevision(): number {
    return this.revision
  }

  /**
   * Makes `doc` the drawing, as a new revision, and marks what changed in it: each object that is
   * not the same object, the lists of children that gained, lost or reordered one, the parts that
   * are not the same, and where on its page each changed object was and is.
   */
  set(doc: Document): void {
    const before = this.doc
    if (doc === before) return
    this.revision++
    this.doc = doc
    this.fresh = null
    const now = this.revision
    for (const key of new Set([...Object.keys(before), ...Object.keys(doc)])) {
      if (key === 'nodes') continue
      if ((before as Record<string, unknown>)[key] !== (doc as Record<string, unknown>)[key]) {
        this.partChanged.set(key, now)
        this.lastChange = now
      }
    }
    if (before.nodes === doc.nodes) return
    for (const id of Object.keys(doc.nodes)) if (before.nodes[id] !== doc.nodes[id]) this.changed(before, doc, id)
    for (const id of Object.keys(before.nodes)) if (!doc.nodes[id]) this.changed(before, doc, id)
    this.trimMoves()
  }

  private changed(before: Document, after: Document, id: string): void {
    const now = this.revision
    const [was, is] = [before.nodes[id], after.nodes[id]]
    this.nodeChanged.set(id, now)
    this.lastChange = now
    if (!was || !is || was.parent !== is.parent || was.order !== is.order) {
      if (was) this.childrenChanged.set(was.parent ?? ROOTS, now)
      if (is) this.childrenChanged.set(is.parent ?? ROOTS, now)
    }
    const group = (was ?? is)!.type === 'group'
    if (group) {
      // A group's place is that of what it holds, which is on another page when it went to one.
      if (!was || !is || was.parent !== is.parent) {
        if (was) for (const leaf of leavesUnder(before, id)) this.moved(before, leaf)
        if (is) for (const leaf of leavesUnder(after, id)) this.moved(after, leaf)
      }
      return
    }
    if ((was && isContainer(was)) || (is && isContainer(is))) return
    const [from, to] = [was ? this.placeOf(before, was) : null, is ? this.placeOf(after, is) : null]
    // Changed where it stands not at all (its colour, its name): no region holds more or less.
    if (from && to && from.root === to.root && equalValues(from.box, to.box)) return
    if (from) this.moves.push({ revision: now, ...from })
    if (to) this.moves.push({ revision: now, ...to })
  }

  private moved(doc: Document, node: Node): void {
    const place = this.placeOf(doc, node)
    if (place) this.moves.push({ revision: this.revision, ...place })
  }

  private placeOf(doc: Document, node: Node): { root: string; box: Bounds | null } | null {
    const root = rootOf(doc, node.parent)
    return root ? { root: root.id, box: this.footprint(node) } : null
  }

  private trimMoves(): void {
    if (this.moves.length <= MOVES_KEPT) return
    // Let go of whole revisions, the oldest half.
    let cut = this.moves.length >> 1
    while (cut < this.moves.length && this.moves[cut].revision === this.moves[cut - 1].revision) cut++
    this.moves = this.moves.slice(cut)
    this.movesFrom = this.moves.length > 0 ? this.moves[0].revision : this.revision + 1
  }

  /** A query's result for a key, worked out or kept. */
  get<K, V>(query: Query<K, V, E>, key: K): V {
    const memo = this.fetch(query as Query<unknown, unknown, unknown>, key)
    if (this.checking) this.check(memo)
    return memo.value as V
  }

  /** Lets go of the results not asked for in the last `revisions` revisions (all of them but those of this one, by default). */
  forget(revisions = 0): void {
    for (const [key, memo] of this.memos) if (memo.verifiedAt < this.revision - revisions) this.memos.delete(key)
  }

  /** How many results are kept, for tests and the performance monitor. */
  get size(): number {
    return this.memos.size
  }

  private memoKey(query: Query<unknown, unknown, unknown>, key: unknown): string {
    return `${query.name}\u0000${query.keyOf(key)}`
  }

  private fetch(query: Query<unknown, unknown, unknown>, key: unknown, at = this.memoKey(query, key)): Memo {
    const memo = this.memos.get(at)
    if (memo && memo.verifiedAt === this.revision) return memo
    if (memo?.computing) throw new Error(`derive: ${query.name} (${query.keyOf(key)}) asks for itself`)
    if (memo && !this.outOfDate(memo)) {
      memo.verifiedAt = this.revision
      count('derive: kept')
      return memo
    }
    return this.compute(query, key, at, memo)
  }

  private compute(query: Query<unknown, unknown, unknown>, key: unknown, at: string, before: Memo | undefined): Memo {
    const memo: Memo = before ?? { query, key, value: undefined, verifiedAt: 0, changedAt: 0, deps: [], computing: false }
    if (!before) this.memos.set(at, memo)
    const reader = new Tracking(this, this.doc, this.env, this.footprint)
    memo.computing = true
    let value: unknown
    try {
      const run = () => query.compute(reader, key)
      value = profiling() ? span(`derive: ${query.name}`, run) : run()
    } catch (error) {
      if (!before) this.memos.delete(at)
      throw error
    } finally {
      memo.computing = false
    }
    count(`derive: ${query.name} worked out`)
    if (!before || before.verifiedAt === 0 || !query.equal(before.value, value)) {
      memo.value = value
      memo.changedAt = this.revision
    }
    memo.deps = reader.deps()
    memo.verifiedAt = this.revision
    return memo
  }

  /** Whether anything a result read changed since it was last found good. */
  private outOfDate(memo: Memo): boolean {
    const since = memo.verifiedAt
    for (const dep of memo.deps) {
      switch (dep.kind) {
        case 'node':
          if ((this.nodeChanged.get(dep.id) ?? 0) > since) return true
          break
        case 'children':
          if ((this.childrenChanged.get(dep.parent) ?? 0) > since) return true
          break
        case 'part':
          if ((this.partChanged.get(dep.key) ?? 0) > since) return true
          break
        case 'anything':
          if (this.lastChange > since) return true
          break
        case 'region':
          if (this.movedIn(dep.root, dep.box, since)) return true
          break
        case 'query':
          // Brought up to date first: it may be worked out again and come out equal.
          if (this.fetch(dep.query, dep.key, dep.memo).changedAt > since) return true
          break
      }
    }
    return false
  }

  private movedIn(root: string, box: Bounds, since: number): boolean {
    if (since + 1 < this.movesFrom) return true
    for (let i = this.moves.length - 1; i >= 0 && this.moves[i].revision > since; i--) {
      const move = this.moves[i]
      if (move.root === root && (move.box === null || boundsTouch(move.box, box))) return true
    }
    return false
  }

  private check(memo: Memo): void {
    this.fresh ??= new Database(this.doc, { env: this.env, footprint: this.footprint })
    const fresh = this.fresh.get(memo.query, memo.key)
    if (!equalValues(memo.value, fresh)) {
      throw new Error(`derive: ${memo.query.name} (${memo.query.keyOf(memo.key)}) kept a result that differs from the one worked out from nothing: it read something without its reader, or its reader missed a change`)
    }
  }

  /** For the reader: another query, brought up to date. */
  fetchFor(query: Query<unknown, unknown, unknown>, key: unknown): { memo: Memo; at: string } {
    const at = this.memoKey(query, key)
    const memo = this.fetch(query, key, at)
    if (this.checking) this.check(memo)
    return { memo, at }
  }
}

/** The objects a group holds, groups within it opened up. */
function leavesUnder(doc: Document, group: string): Node[] {
  return childrenOf(doc, group).flatMap((node) => (node.type === 'group' ? leavesUnder(doc, node.id) : [node]))
}

/** The reader of one query being worked out, which writes down what it read. */
class Tracking<E> implements Reader<E> {
  private readonly read = new Map<string, Dep>()

  constructor(
    private readonly db: Database<E>,
    private readonly doc: Document,
    readonly env: E,
    private readonly footprint: (node: Node) => Bounds | null,
  ) {}

  deps(): Dep[] {
    return [...this.read.values()]
  }

  node(id: string): Node | undefined {
    if (!this.read.has(`n${id}`)) this.read.set(`n${id}`, { kind: 'node', id })
    return this.doc.nodes[id]
  }

  childIds(parent: string | null): readonly string[] {
    const key = parent ?? ROOTS
    if (!this.read.has(`c${key}`)) this.read.set(`c${key}`, { kind: 'children', parent: key })
    // The tree has the pages and components under null.
    return childrenOf(this.doc, parent as string).map((node) => node.id)
  }

  part<P extends Part>(key: P): Document[P] {
    if (!this.read.has(`p${key}`)) this.read.set(`p${key}`, { kind: 'part', key })
    return this.doc[key]
  }

  region(root: string, box: Bounds): readonly string[] {
    const at = `r${root} ${box.minX} ${box.minY} ${box.maxX} ${box.maxY}`
    if (!this.read.has(at)) this.read.set(at, { kind: 'region', root, box: { ...box } })
    return leavesOf(this.doc, root)
      .filter((node) => {
        const place = this.footprint(node)
        return place === null || boundsTouch(place, box)
      })
      .map((node) => node.id)
  }

  get<K, V>(query: Query<K, V, E>, key: K): V {
    const { memo, at } = this.db.fetchFor(query as Query<unknown, unknown, unknown>, key)
    if (!this.read.has(`q${at}`)) this.read.set(`q${at}`, { kind: 'query', query: query as Query<unknown, unknown, unknown>, key, memo: at })
    return memo.value as V
  }

  document(): Document {
    this.read.set('*', { kind: 'anything' })
    return this.doc
  }
}
