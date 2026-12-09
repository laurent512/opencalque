import type { Registry } from '../registry'
import type { Document } from '../schema'
import { Database } from './engine'
import { footprintsFor } from './footprint'

/*
 * The databases of code that has a drawing and a registry and nothing else, which is most of the
 * core until it is moved to taking a database (docs/INCREMENTAL.md): two for each registry, each
 * set to the drawing it is asked about. Two, as the editor asks about two drawings by turns during
 * a gesture (the preview, and the drawing as it was for the panels at the side), and one database
 * set to each by turns would mark the same changes again at every turn. Setting a database to any
 * drawing is right, related to the one before or not; only the work kept differs.
 */

interface Shared {
  version: number
  generation: number
  databases: Database<Registry>[]
  /** The latest results, shared by its databases (`DatabaseOptions.shared`). */
  results: Map<string, unknown>
}

const shared = new WeakMap<Registry, Shared>()
let checking = false
/** Changed by `checkDerived`, which lets go of every database made before. */
let generation = 0
/** Every so many revisions, results not asked for in as many are let go. */
const FORGET_EVERY = 64

/**
 * Makes the shared databases check every result against one worked out from nothing (`check`),
 * from now on: for tests, and for looking into a drawing drawn wrong.
 */
export function checkDerived(on: boolean): void {
  checking = on
  generation++
}

/** Whether results are checked against ones worked out from nothing (`checkDerived`): what keeps results outside the databases checks itself then too. */
export const derivedChecked = (): boolean => checking

/** The database for `doc` and `registry`, set to `doc`. */
export function derivedFor(doc: Document, registry: Registry): Database<Registry> {
  let entry = shared.get(registry)
  if (!entry || entry.version !== registry.version || entry.generation !== generation) {
    entry = { version: registry.version, generation, databases: [], results: new Map() }
    shared.set(registry, entry)
  }
  const { databases } = entry
  const at = databases.findIndex((db) => db.current === doc)
  if (at >= 0) {
    const db = databases[at]
    if (at > 0) databases.splice(at, 1), databases.unshift(db)
    return db
  }
  const results = entry.results
  const make = () => new Database<Registry>(doc, { env: registry, footprint: footprintsFor(registry), check: checking, shared: results })
  // Checked, one database takes every drawing, so that what was kept is always what is checked.
  if (databases.length < (checking ? 1 : 2)) {
    const db = make()
    databases.unshift(db)
    return db
  }
  // Asked about another drawing while working one out: one of its own, kept for nothing.
  const free = databases.findLastIndex((db) => !db.busy)
  return free < 0 ? make() : reuse(databases, free, doc)
}

function reuse(databases: Database<Registry>[], at: number, doc: Document): Database<Registry> {
  const db = databases[at]
  db.set(doc)
  if (db.currentRevision % FORGET_EVERY === 0) db.forget(FORGET_EVERY)
  databases.splice(at, 1)
  databases.unshift(db)
  return db
}
