import { childrenOf, isContainer, leavesOf } from '../document'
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
   * (`footprintOf`) meets `box`, sorted by id (not in the order of the drawing: a region is a
   * place). What is read of each is read with `node`. Given `types`, only those of these types,
   * and only a change of one of them works the query out again: a wall is drawn from the walls and
   * the doors and windows near it, and furniture moved near it, or a component placed (which stands
   * anywhere, its footprint not known), changes nothing of it.
   */
  region(root: string, box: Bounds, types?: readonly Node['type'][]): readonly string[]
  /**
   * The ids of what is drawn on a page or in a component, groups opened up, of one type, in the
   * order of the drawing: worked out again when one of them comes, goes or changes its order, not
   * when one changes otherwise (what is read of each is read with `node`).
   */
  ofType(root: string, type: Node['type']): readonly string[]
  /** Another query's result. */
  get<K, V>(query: Query<K, V, E>, key: K): V
  /** The whole drawing, for code not yet moved to the reader: what reads it is worked out again after any change. */
  document(): Document
  /**
   * The whole drawing, read without depending on it: only for handing to code not yet moved to the
   * reader, once all that code will look at has been read through the reader. Nothing but `check`
   * proves that it was, so a query that uses it is tested with `check` on drawings that exercise it.
   */
  untracked(): Document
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
  /**
   * The latest result of each query and key, shared by databases of the same drawings: a result
   * worked out equal to the one there is that object, whichever database worked it out.
   */
  shared?: Map<string, unknown>
}

/** What a result read, by kind of read: what it is checked against when next asked for. */
interface Deps {
  nodes: string[]
  children: string[]
  parts: Part[]
  regions: { root: string; box: Bounds; types?: readonly string[] }[]
  types: string[]
  queries: { query: Query<unknown, unknown, unknown>; key: unknown; memo: string }[]
  anything: boolean
}

const NO_DEPS: Deps = { nodes: [], children: [], parts: [], regions: [], types: [], queries: [], anything: false }

interface Memo {
  query: Query<unknown, unknown, unknown>
  key: unknown
  value: unknown
  /** The revision it was last found good at. */
  verifiedAt: number
  /** The revision its value last changed at; a result equal to the one before keeps it. */
  changedAt: number
  deps: Deps
  /** Being worked out: asked for again then is a cycle. */
  computing: boolean
}

/** Where an object stood or stands on a page, at the revision it changed. */
interface Moved {
  revision: number
  root: string
  box: Bounds | null
  /** The type of what moved. */
  type: string
}

/** The changes of places kept: past that many, those of the oldest revisions are let go, and a result checked before them is worked out again. */
const MOVES_KEPT = 50_000
/** Past this many objects changed in one revision, every place and every order counts as changed. */
const WHOLESALE = 500
const ROOTS = '\u0000'
const typeKey = (root: string, type: string) => `${root}\u0000${type}`

/**
 * The page or component an object is drawn on when only groups lie between them, which is what
 * `leavesOf` gives; null for what a view holds, or an object with no page.
 */
function leafRoot(doc: Document, node: Node): string | null {
  let parent = node.parent
  for (let hops = 0; parent !== null && hops < 1000; hops++) {
    const holder = doc.nodes[parent]
    if (!holder) return null
    if (isContainer(holder)) return holder.id
    if (holder.type !== 'group') return null
    parent = holder.parent
  }
  return null
}

/** Objects are filed by the squares of this many millimetres that their footprint covers. */
const CELL = 1000
/** An object or a region over more squares than this is looked at everywhere instead. */
const MOST_CELLS = 4096

const cellsOf = (box: Bounds): [number, number, number, number] | null => {
  const [x0, x1, y0, y1] = [Math.floor(box.minX / CELL), Math.floor(box.maxX / CELL), Math.floor(box.minY / CELL), Math.floor(box.maxY / CELL)]
  return (x1 - x0 + 1) * (y1 - y0 + 1) <= MOST_CELLS ? [x0, x1, y0, y1] : null
}

/** A square as one number: plans stay well within a million kilometres of their origin. */
const cellKey = (x: number, y: number) => (x + 0x2000000) * 0x4000000 + (y + 0x2000000)

/** Where each object of one page stands, filed by the squares its footprint covers. */
class Places {
  private readonly boxes = new Map<string, Bounds | null>()
  private readonly cells = new Map<number, Set<string>>()
  /** Those with no footprint, or one over too many squares. */
  private readonly wide = new Set<string>()

  has(id: string): boolean {
    return this.boxes.has(id)
  }

  box(id: string): Bounds | null {
    return this.boxes.get(id) ?? null
  }

  add(id: string, box: Bounds | null): void {
    if (this.boxes.has(id)) this.remove(id)
    this.boxes.set(id, box)
    const cells = box && cellsOf(box)
    if (!cells) return void this.wide.add(id)
    const [x0, x1, y0, y1] = cells
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const key = cellKey(x, y)
        const list = this.cells.get(key)
        if (list) list.add(id)
        else this.cells.set(key, new Set([id]))
      }
  }

  remove(id: string): void {
    if (!this.boxes.has(id)) return
    const box = this.boxes.get(id)!
    this.boxes.delete(id)
    const cells = box && cellsOf(box)
    if (!cells) return void this.wide.delete(id)
    const [x0, x1, y0, y1] = cells
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) this.cells.get(cellKey(x, y))?.delete(id)
  }

  within(box: Bounds): string[] {
    const meets = (id: string) => {
      const place = this.boxes.get(id)
      return place === null || place === undefined || boundsTouch(place, box)
    }
    const found = new Set<string>(this.wide)
    const cells = cellsOf(box)
    if (!cells) {
      for (const id of this.boxes.keys()) if (meets(id)) found.add(id)
    } else {
      const [x0, x1, y0, y1] = cells
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (const id of this.cells.get(cellKey(x, y)) ?? []) if (meets(id)) found.add(id)
    }
    return [...found].sort()
  }
}

export class Database<E = unknown> {
  private doc: Document
  private revision = 1
  private readonly memos = new Map<string, Memo>()
  /** The revision each object, list of children and part last changed at; none is 0. */
  private readonly nodeChanged = new Map<string, number>()
  private readonly childrenChanged = new Map<string, number>()
  private readonly partChanged = new Map<string, number>()
  /** The revision the objects of each type on each page last came, went or changed order at, by `typeKey`. */
  private readonly typesChanged = new Map<string, number>()
  /** Where each object stands, on the pages a region was asked of. */
  private readonly places = new Map<string, Places>()
  /** The last revision at which so much changed that every place and order counts as changed (`WHOLESALE`). */
  private wholesale = 0
  private lastChange = 0
  private moves: Moved[] = []
  /** The oldest revision whose changes of place are all still in `moves`. */
  private movesFrom = 1
  private readonly footprint: (node: Node) => Bounds | null
  private readonly env: E
  private readonly checking: boolean
  /** The same drawing with nothing kept, which `check` compares with; made again at each revision. */
  private fresh: Database<E> | null = null
  /** How many queries are being worked out, one inside another. */
  private computing = 0
  /** The latest result of each query and key, shared with other databases (`DatabaseOptions.shared`). */
  private readonly shared: Map<string, unknown> | undefined

  constructor(doc: Document, options: DatabaseOptions<E>) {
    this.doc = doc
    this.env = options.env
    this.footprint = options.footprint ?? footprintOf
    this.checking = options.check ?? false
    this.shared = options.shared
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
    if (doc === this.doc) return
    if (this.computing > 0) throw new Error('derive: the drawing was set while a query was being worked out')
    span('derive: what changed', () => this.mark(doc))
  }

  private mark(doc: Document): void {
    const before = this.doc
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
    const changed = Object.keys(doc.nodes).filter((id) => before.nodes[id] !== doc.nodes[id])
    for (const id of Object.keys(before.nodes)) if (!doc.nodes[id]) changed.push(id)
    if (changed.length > WHOLESALE) {
      // Most of the drawing changed at once (all of it moved): every place and every order counts
      // as changed, which is cheaper than following each, and the places are found again when asked.
      this.wholesale = now
      this.places.clear()
      for (const id of changed) {
        const [was, is] = [before.nodes[id], doc.nodes[id]]
        this.nodeChanged.set(id, now)
        if (!was || !is || was.parent !== is.parent || was.order !== is.order) {
          if (was) this.childrenChanged.set(was.parent ?? ROOTS, now)
          if (is) this.childrenChanged.set(is.parent ?? ROOTS, now)
        }
      }
      this.lastChange = now
      return
    }
    for (const id of changed) this.changed(before, doc, id)
    this.trimMoves()
  }

  private changed(before: Document, after: Document, id: string): void {
    const now = this.revision
    const [was, is] = [before.nodes[id], after.nodes[id]]
    this.nodeChanged.set(id, now)
    this.lastChange = now
    const reordered = !was || !is || was.parent !== is.parent || was.order !== is.order
    if (reordered) {
      if (was) this.childrenChanged.set(was.parent ?? ROOTS, now)
      if (is) this.childrenChanged.set(is.parent ?? ROOTS, now)
    }
    if ((was ?? is)!.type === 'group') {
      // A group's place is that of what it holds, which is on another page when it went to one,
      // and the order of what it holds is that of the group among what is beside it.
      if (!reordered) return
      const moved = !was || !is || was.parent !== is.parent
      if (was) for (const leaf of leavesUnder(before, id)) this.left(before, leaf, moved)
      if (is) for (const leaf of leavesUnder(after, id)) this.came(after, leaf, moved)
      return
    }
    if ((was && isContainer(was)) || (is && isContainer(is))) return
    const [from, to] = [was ? leafRoot(before, was) : null, is ? leafRoot(after, is) : null]
    if (reordered || from !== to) {
      if (was && from) this.typesChanged.set(typeKey(from, was.type), now)
      if (is && to) this.typesChanged.set(typeKey(to, is.type), now)
    }
    const old = was && from ? this.boxOf(from, was) : null
    const box = is && to ? this.footprint(is) : null
    // Changed where it stands not at all (its colour, its name): no region holds more or less.
    if (from && to && from === to && equalValues(old, box)) return
    if (was && from) {
      this.moves.push({ revision: now, root: from, box: old, type: was.type })
      this.places.get(from)?.remove(id)
    }
    if (is && to) {
      this.moves.push({ revision: now, root: to, box, type: is.type })
      this.places.get(to)?.add(id, box)
    }
  }

  /** An object that left its place (its group went elsewhere or in another order), or only changed its order among the rest when `moved` is false. */
  private left(doc: Document, leaf: Node, moved: boolean): void {
    const root = leafRoot(doc, leaf)
    if (!root) return
    this.typesChanged.set(typeKey(root, leaf.type), this.revision)
    if (!moved) return
    this.moves.push({ revision: this.revision, root, box: this.boxOf(root, leaf), type: leaf.type })
    this.places.get(root)?.remove(leaf.id)
  }

  private came(doc: Document, leaf: Node, moved: boolean): void {
    const root = leafRoot(doc, leaf)
    if (!root) return
    this.typesChanged.set(typeKey(root, leaf.type), this.revision)
    if (!moved) return
    const box = this.footprint(leaf)
    this.moves.push({ revision: this.revision, root, box, type: leaf.type })
    this.places.get(root)?.add(leaf.id, box)
  }

  /** Where an object stood, as kept when its page's places are, else worked out. */
  private boxOf(root: string, node: Node): Bounds | null {
    const places = this.places.get(root)
    return places?.has(node.id) ? places.box(node.id) : this.footprint(node)
  }

  /** The ids of what is on `root`, groups opened up, whose footprint meets `box`, by id. */
  within(root: string, box: Bounds): string[] {
    let places = this.places.get(root)
    if (!places) {
      places = new Places()
      if (this.doc.nodes[root]) for (const leaf of leavesOf(this.doc, root)) places.add(leaf.id, this.footprint(leaf))
      this.places.set(root, places)
    }
    return places.within(box)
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

  /** Whether a query is being worked out: the drawing must not be set then. */
  get busy(): boolean {
    return this.computing > 0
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
    const memo: Memo = before ?? { query, key, value: undefined, verifiedAt: 0, changedAt: 0, deps: NO_DEPS, computing: false }
    if (!before) this.memos.set(at, memo)
    const reader = new Tracking(this, this.doc, this.env)
    memo.computing = true
    this.computing++
    let value: unknown
    try {
      const run = () => query.compute(reader, key)
      value = profiling() ? span(`derive: ${query.name}`, run) : run()
    } catch (error) {
      if (!before) this.memos.delete(at)
      throw error
    } finally {
      memo.computing = false
      this.computing--
    }
    count(`derive: ${query.name} worked out`)
    // Equal to the result another database sharing with this one holds: that very object, so that what
    // is kept by it (a shadow, by the outline it is cast from) is found again whichever database gave it.
    const shared = this.shared?.get(at)
    if (shared !== undefined && shared !== value && query.equal(shared, value)) value = shared
    if (!before || before.verifiedAt === 0 || !query.equal(before.value, value)) {
      memo.value = value
      memo.changedAt = this.revision
    }
    memo.deps = reader.deps()
    memo.verifiedAt = this.revision
    this.shared?.set(at, memo.value)
    return memo
  }

  /** Whether anything a result read changed since it was last found good. */
  private outOfDate(memo: Memo): boolean {
    const since = memo.verifiedAt
    const deps = memo.deps
    if (deps.anything && this.lastChange > since) return true
    for (const id of deps.nodes) if ((this.nodeChanged.get(id) ?? 0) > since) return true
    for (const key of deps.parts) if ((this.partChanged.get(key) ?? 0) > since) return true
    for (const parent of deps.children) if ((this.childrenChanged.get(parent) ?? 0) > since) return true
    if (this.wholesale > since && (deps.types.length > 0 || deps.regions.length > 0)) return true
    for (const key of deps.types) if ((this.typesChanged.get(key) ?? 0) > since) return true
    for (const { root, box, types } of deps.regions) if (this.movedIn(root, box, since, types)) return true
    // Last, as bringing them up to date may work them out again (and find them equal).
    for (const { query, key, memo: at } of deps.queries) if (this.fetch(query, key, at).changedAt > since) return true
    return false
  }

  private movedIn(root: string, box: Bounds, since: number, types?: readonly string[]): boolean {
    if (since + 1 < this.movesFrom) return true
    for (let i = this.moves.length - 1; i >= 0 && this.moves[i].revision > since; i--) {
      const move = this.moves[i]
      if (move.root === root && (!types || types.includes(move.type)) && (move.box === null || boundsTouch(move.box, box))) return true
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
  private readonly nodes = new Set<string>()
  private readonly children = new Set<string>()
  private readonly parts = new Set<Part>()
  private readonly regions = new Map<string, { root: string; box: Bounds }>()
  private readonly types = new Set<string>()
  private readonly queries = new Map<string, { query: Query<unknown, unknown, unknown>; key: unknown; memo: string }>()
  private anything = false

  constructor(
    private readonly db: Database<E>,
    private readonly doc: Document,
    readonly env: E,
  ) {}

  deps(): Deps {
    return { nodes: [...this.nodes], children: [...this.children], parts: [...this.parts], regions: [...this.regions.values()], types: [...this.types], queries: [...this.queries.values()], anything: this.anything }
  }

  node(id: string): Node | undefined {
    this.nodes.add(id)
    return this.doc.nodes[id]
  }

  childIds(parent: string | null): readonly string[] {
    this.children.add(parent ?? ROOTS)
    // The tree has the pages and components under null.
    return childrenOf(this.doc, parent as string).map((node) => node.id)
  }

  part<P extends Part>(key: P): Document[P] {
    this.parts.add(key)
    return this.doc[key]
  }

  region(root: string, box: Bounds, types?: readonly Node['type'][]): readonly string[] {
    const at = `${root} ${box.minX} ${box.minY} ${box.maxX} ${box.maxY} ${types?.join(',') ?? ''}`
    if (!this.regions.has(at)) this.regions.set(at, { root, box: { ...box }, ...(types ? { types: [...types] } : {}) })
    const found = this.db.within(root, box)
    return types ? found.filter((id) => types.includes(this.doc.nodes[id]?.type)) : found
  }

  ofType(root: string, type: Node['type']): readonly string[] {
    this.types.add(typeKey(root, type))
    return this.doc.nodes[root] ? leavesOf(this.doc, root).flatMap((node) => (node.type === type ? [node.id] : [])) : []
  }

  get<K, V>(query: Query<K, V, E>, key: K): V {
    const { memo, at } = this.db.fetchFor(query as Query<unknown, unknown, unknown>, key)
    if (!this.queries.has(at)) this.queries.set(at, { query: query as Query<unknown, unknown, unknown>, key, memo: at })
    return memo.value as V
  }

  document(): Document {
    this.anything = true
    return this.doc
  }

  untracked(): Document {
    return this.doc
  }
}
