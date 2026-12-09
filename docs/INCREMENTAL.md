# What is worked out from the drawing, worked out again only where it changed

A plan, not yet the design in use: ARCHITECTURE.md describes what runs today. This file says where the core goes from here, why, in what order, and what is done.

## Why

Issue #66: on a drawing of 1 331 objects with a sun, each step of a drag took about 450 ms, whatever was dragged, a dimension as much as a wall. The sun's shade, 3 593 solids through Clipper, was worked out again at every step, because a sun is drawn from every type of object (`DRAWN_FROM` in `scene.ts`) and its cache was let go when any object changed (`solidsOf` in `sunlight.ts`). Without the sun, a sofa dragged still drew again all 260 walls and 325 objects, since walls are drawn from every `parametric`; a wall dragged spent a third of its step looking for new rooms.

The sun is the latest of a series. The core keeps 26 caches of its own (`WeakMap`s), nearly all keyed on `doc.nodes`, which every `applyOps` replaces: at each step of a drag the tree, the walls, the openings, the outlines of walls and the rooms are indexed again from nothing, and `keepsItem` with `DRAWN_FROM` wins back part of it, type by type. Each slowness has had a fix of its own, each cache its own rule of when it is out of date. Painting is not the cost: in Chrome's profile of the drag, `drawImage` and the canvas are a small part. A faster renderer would leave the drag at 450 ms.

## The design

**How a query is told what changed.** By comparing the objects of the two states in `Database.set`, not by reading the operations: an operation does more than it names (removing a node takes along what is in it, its links, its tags and a component's placements; removing a layer, a colour or a material rewrites the objects that used it), and reading changes from operations would repeat all `applyOps` knows. A core in Rust would have its own apply say what it wrote. The comparison is a pass over the objects at each new state, a millisecond for ten thousand.

**Queries.** All that is worked out from the drawing (the index of the walls, the outline of a wall, where a door is in its wall, the rooms, the solids of a page, the shade, an item of the scene) is a query: a pure function of a reader and a key, kept once worked out (`derive/` in the core). While it runs, every read goes through the reader, which writes down what was read:

- `node(id)`: one object;
- `childIds(parent)`: which objects a page, a group or a component holds, in order (ids only: what is read of each is read with `node`, and so depended on);
- `part(key)`: a part of the drawing other than its objects (`layers`, `materials`, `settings`…);
- `region(root, box)`: the objects of a page whose footprint meets a box, sorted by id: what is near, which is what a wall, a door or a room is drawn from. A footprint is where an object's own numbers put it (`footprintOf`): a wall by its ends and thickness, an object placed by what its kind builds (`placedFootprint`), a room or a text at its point (its floor is the walls', its box its letters'); none (a component placed, a viewpoint) is everywhere. The database keeps them in a grid of squares of a metre for each page, kept up to date by `set`;
- `ofType(root, type)`: the objects of a type on a page, in the order of the drawing, worked out again only when one of them comes, goes or changes its order;
- `get(query, key)`: another query;
- `document()`: the whole drawing, for code not yet moved to the reader: it depends on any change, which is always right and never quick;
- `untracked()`: the whole drawing, depending on nothing, to hand to code not yet moved once all it will look at has been read through the reader. Only `check` proves that it was, so a query using it gets tests that fail without each of its reads (below).

**Revisions.** Each new state of the drawing is a revision. Setting it (`Database.set`) marks, at that revision, each object that changed, the lists of children that changed, the parts that changed, and where on its page each changed object was and is (its footprints, old and new). A query kept is still good when nothing it read was marked since it was last checked; it is checked only when asked for, its own queries first (as Salsa does, the incremental engine of rust-analyzer).

**Early stop.** A query worked out again that gives a result equal to the one it had keeps the one it had, and what was worked out from it stays good. Moving a dimension leaves the solids of the page equal; the shade is then not worked out again, without a rule saying so.

**Right by default.** Code that reads the drawing whole depends on everything; moved to the reader it depends on what it reads. A footprint not known (`null`) is everywhere. So code is moved over a part at a time, and nothing is ever drawn out of date for not having been moved.

**Checked.** In tests, and when asked for in development, each query given is compared with the same query worked out from nothing (`check`); a read that went round the reader shows as a difference, naming the query and its key. A property test edits drawings at random and asks for the same.

**Now or settled.** A query says whether it must be right at every frame or may be settled: during a gesture a settled one (the shade, rooms put in by themselves, tables of quantities, views) shows what it had and is worked out when the gesture ends, or when the app is idle, and later in a worker holding a copy of the drawing that it keeps by applying the same operations, as a collaborator would. Export, print, the CLI and the MCP server always ask for it now.

**What is drawn.** The canvas files the items of the scene by where they are, once, for painting what is in view, picking, snapping and boxing, which each go through the whole scene today.

**Measured.** `pnpm bench` replays gestures on drawings made for it and on any drawing given, and prints the time of a step and the work done in it (items drawn again, shades worked out, queries worked out again). Work is counted, not timed, for what the tests check (`packages/bench/test/budgets.test.ts`): a count is the same on every computer. Each stage lowers the budgets it was meant to lower.

## Rules this brings (to CLAUDE.md as each stage lands)

- What is worked out from the drawing is a query of `derive/`, never a new `WeakMap` keyed on `doc.nodes`.
- A kind reads the drawing through its reader.
- Anything slow says whether it is needed now or may be settled.
- A change that may make a gesture slower runs `pnpm bench`, and a budget is never raised without saying why.

## Kept open for a core in Rust

Not decided, but not to be made hard. The engine is that of Salsa, which a core in Rust would use as it is. So:

- reads are calls on the reader, never caught by a JavaScript `Proxy`;
- what changed is said by revisions, never by comparing objects by identity outside the place where a state is set (`Database.set` compares them today; from operations later, which is what a Rust core would get);
- queries are pure: nothing captured from outside, nothing changed in a result kept, nothing a garbage collector may take away; maps are iterated in an order set by the code;
- keys are values (strings, numbers, records of them), results are values compared by `equal`;
- the drawings with the SVGs they draw (`drawings.test.ts`), the check against a scene worked out from nothing and the fixtures of the benchmark are written to be run against any core: a core in another language is right when it draws the same from the same files.

What would not port by itself is the geometry: walls and their joints, rooms, the shade, the kinds and the objects of architecture, some 27 000 lines.

## Stages

Each can be released alone, and is measured before and after.

| | Stage | Done when | State |
|---|---|---|---|
| 0 | `pnpm bench`, its counts, drawings made for it, budgets in the tests | the counts of today are the budgets | done |
| 1 | The engine: queries, revisions, footprints, early stop, check, property test | its tests pass | done |
| 2 | The indexes as queries: tree, walls, openings, fixtures on walls, outlines of walls, rooms | none is made again from nothing at a step that leaves its page alone | started: places, footprints of objects placed, the outlines of walls |
| 3 | The items of the scene as queries; `DRAWN_FROM` and `keepsItem` removed | a sofa dragged draws again the sofa and the walls it meets | done by place, not yet as queries (3a, below) |
| 4 | Settled queries: the shade, rooms put in by themselves, tables, views; then the worker | #66: a drag on a drawing with a sun as quick as without | tables wait (4a); the shade painted on the screen (4c), which made the worker of 4b needless; rooms and views to do |
| 5 | The scene filed by place, for painting, picking and snapping | picking and snapping cost what is under the pointer | |

### Stage 0, what there is

`packages/bench`: `syntheticPlan` builds a building of flats of the size asked for (walls, doors, windows, a sofa and a table in a group, a bed, rooms, dimensions, and a sun when asked), `drag` replays a drag as the Select tool does it (`moveOps` and `wallFollowOps`, `applyEdit`, rooms put in by themselves looked for, the scene built from the one before) and gives the time of a step and its counts; `scenariosOf` chooses what to drag on any drawing. `pnpm bench` runs every scenario on the synthetic plans and on the drawings given on the command line, or kept in `packages/bench/drawings/`, which git leaves out: a drawing someone sent stays on the computer it was sent to. The counts of today are the budgets of `budgets.test.ts`.

Measured when it was made (milliseconds of one computer; the counts are those of any):

| A step of | 100 flats | 12 flats and a sun | #66 (1 331 objects, a sun) |
|---|---|---|---|
| dragging a dimension | 2.6 ms, 1 item | 32 ms, 2 items, 1 shade | 483 ms, 2 items, 1 shade |
| dragging an object | 47 ms, 1 300 items | 27 ms, 157 items, 1 shade | 557 ms, 692 items, 1 shade |
| dragging a wall | 83 ms, 1 302 items (42 ms looking for rooms) | 34 ms, 159 items, 1 shade | 552 ms, 705 items, 1 shade |

Not there yet: what the editor does around the core during a gesture (snapping, picking, painting), which the browser shows; Chrome's profiler, driven by Playwright on the built editor, is how #66 was measured there, and is to come into `pnpm bench` as a second part.

### Stage 1, what there is

`packages/core/src/derive/`: `query`, `Database` (`set`, `get`, `check`, `forget`), the reader, footprints (`footprintOf`). Tested in `packages/core/test/derive.test.ts`: each kind of read, the early stop, a cycle, a read round the reader caught by `check`, and random edits on five seeds (moving, adding and removing walls, moving them in and out of a group, hiding it, adding layers), checked at every step; breaking the test of regions or of parts in the engine makes them fail.

**The databases of code that has only a drawing** (`derivedFor(doc, registry)`, `derive/shared.ts`): most of the core takes a drawing and a registry, not a database, until it is moved to taking one. Two databases are kept for each registry, each set to the drawing it is asked about: the editor asks about two by turns during a gesture (the preview, and the drawing as it was for the panels at the side), and one database set to each by turns would mark the same changes again at every turn. Setting a database to any drawing is right, related to the one before or not; only what is kept differs. Asked about another drawing while working one out, it makes one for that question alone.

**Checked everywhere.** `pnpm test:derived` runs every test with the shared databases checking each result they give (`checkDerived`, set up by `packages/core/test/check-derived.ts`); checked, one database takes every drawing, so that what was kept is what is checked (with two, the second drawing of a test got a database of its own and nothing kept was ever compared, which hid a missing read).

### Stage 2, what there is

1. **Places kept by the database**: the grid of footprints of each page, made the first time a region of it is asked for and kept up to date by `set`, so that `region` costs what is in the box.
2. **Footprints of objects placed** (`placedFootprint`): the box of what the kind builds about its origin, kept by the object's parameters (moving it leaves them the same object), its corners placed as the object is. A text drawn by a kind stays readable, not mirrored with its object, so it counts as a square round its anchor. Tested for every kind that ships, turned, scaled and mirrored at random.
3. **The outline of a wall** (`wallPolygons`, the query `outline of wall` in `walls/outline.ts`), which replaced a cache keyed on `doc.nodes`. It reads the wall, what stands where it does with the groups of each (whether they show, and their order, which says which wall is over which and which a door is set in), the layers (which doors and windows show) and the materials (a wall is of the material it names only when the drawing has it), then hands the drawing to `wallParts` (`untracked`). Each read has a test that fails without it (`derived-walls.test.ts`), with random edits of the drawings of 1.0 under `check`. The order of all the walls (`ofType`) turned out not to be needed: the order of two walls is that of their own keys and those of their groups, read already, and reading it would have worked out every outline again whenever a wall was added.

What was learnt doing it:

- Removing each read in turn and running the tests is what showed which tests prove anything: the random edits never hid the layer of a door, and a two-database bridge hid every mistake from a test of two steps.
- A footprint of none is everywhere, and costs that much: rooms had none, so every wall read all 200 rooms of a plan, and any change to a room would have worked out every outline again.
- The engine costs something per result: 500 outlines all worked out again (every wall moved) take 26 ms through queries against 15 ms directly. A drag that moves a few walls keeps all the others; the outline was a small part of drawing a wall, the rest being drawn again because the wall's item is (stage 3).

### Stage 2, next

1. **The walls of a page** (`wallIndex`), read by `ofType` and the walls' own nodes, kept while a sofa moves.
2. **The doors and windows of a wall** (`openingIndex`) and **what is fixed on its faces** (`mountIndex`), read by region along the wall: `openingIndex` is now the largest part of an outline worked out again.
3. **Rooms**: the walls round a room's point, by region, and rooms put in by themselves looked for only where walls moved (half the step of a wall dragged on a plan of a hundred flats).

Each step: the query, a test for each of its reads that fails without it, `pnpm test:derived`, the code it replaces taken out, and the budgets lowered.

### Stage 3a: items kept by where things stand

Before the items of the scene are queries, `keepsItem` keeps walls, rooms, doors and objects unless something they are drawn from changed where they stand (ARCHITECTURE, "Canvas": `BY_PLACE`, `changesOf`, `withJoined`), using the footprints of the engine. Dragging an object on a plan of a hundred flats draws 6 items a step instead of 1 300.

It is tested the way the queries are: `scene-incremental.test.ts` builds the scene step by step through edits made at random (`random-edits.ts`: things moved as the Select tool moves them, wall ends, doors slid, things, groups and layers hidden, walls and groups put above and below, added and deleted) on the drawings of 1.0 and on a plan of walls in groups made for it (`groupedPlan`), and compares each step with the scene built from nothing; a run of 40 seeds of 80 steps passed before it was committed. Making it found a bug of the rule by type, in releases already: a group put above the others left the walls beside what it holds drawn as they were. Each of its rules has a test that fails without it, but the margin (`REACH`): the footprints of walls take in a whole thickness, which already covers the distances at which walls join and rooms close.

### Stage 4a: what waits while a gesture is under way

The shade of a sun and a table of quantities keep what they drew while a gesture is under way, and are drawn again once it ends (ARCHITECTURE, "Canvas" and "The sun"); the shade is also kept whenever the plan is raised the same for it. A sun turned to another hour still casts each hour's shade. On the drawing of #66, a step of a drag went from 465 ms to 2 ms for a dimension, 24 ms for a table placed and 32 ms for a wall; the release works the shade out once, about 0.4 s there. In the editor, measured in Chromium on that drawing, frames stayed at 16 ms (35 ms at most nine times in ten) while dragging and with the Move tool.

### Stage 4b: the shade worked out by a worker

Turning a sun to another hour asks for a new shade at every step, which waiting for the end of the gesture cannot help: on the drawing of #66 each step stopped the app for half a second (reported once 4a was in). The shade is now worked out by a worker (ARCHITECTURE, "The sun"). It needs no copy of the drawing kept by operations, as the design above thought: what casts the shade is plain numbers (`ShadeInput`), handed to the worker when it changes, and the geometry (`shadeOf`) needs nothing else. The editor draws on meanwhile with the shade it had, and again when the new one arrives. Measured in Chromium on that drawing: dragging the sun through its day, frames of 14 ms (42 ms at most nine times in ten, 55 ms at worst); ten hours typed one after the other, frames of 17 ms; letting go of a table that casts shade, no pause. The shades it gives are the very ones worked out at once (compared byte for byte on that drawing and on a plan made for it), and `scene-incremental.test.ts` checks, with a stand-in worker, that a sun waiting for its shade is drawn again once it arrives, also with the gesture still under way and the pointer still, and that a worker that fails gives the shade back to be worked out at once. The browser test of the sun and a test of the desktop app check that the worker runs there.

### Stage 4c: the shade painted

With the worker, the shade arrived a moment after the hour or what moved: it did not follow the hand, as a wall does (the owner, testing it). Painting it from the shadow of each thing (ARCHITECTURE, "The sun") is what does: a few milliseconds where working it out was half a second. The worker of 4b and the shade waiting for the end of a gesture (4a, for the sun) were taken out: the engine of `derive/` is what keeps a step cheap now (the solids of each wall a query, regions read by type so that furniture moved near a wall leaves it alone, results shared by the two databases of the bridge so that what is kept by object, a shadow by its outline, is found again whichever database gave it). Measured in Chromium on the drawing of #66: dragging the sun through its day, frames of 16 ms (29 ms at most nine times in ten); a table dragged, its shadow following, 16 ms (55 ms); a wall, 15 ms (68 ms); the release, under 100 ms.

### Stage 4d: what moves much at once

Moving a floor of a plan as a group, or all of it, stayed slow once the shade was painted (the owner: "I literally move a lot of stuff but nothing really changes"). What was done, measured in Chromium on the drawing of #66 (and the same drawing with a floor grouped, Groupe ABDCD):

- `dimensionFollowOps` asked every wall of the plan, in both drawings, for its doors and windows, for each object moved, the walls of the drawing after in the drawing before (not indexed there): 18 of 20 seconds of a drag of the group. The walls each opening is in are now found once, each wall in its own drawing; the ends of dimensions look among the points that moved by squares; walls far from a wall moved are left out by their box. In releases already, any object moved on a large plan paid for it.
- The size of the selection in Properties drew each thing selected again at each step (the sun with its exact shade, half a second); it is the boxes of the scene the canvas draws.
- The rules of ARCHITECTURE, "Canvas" (a gesture that moves much at once): no shade, rooms at the end, what moved whole moved as drawn, many changes as one box, the same preview kept.

Dragging the whole plan: frames of 16 ms, 29 ms at most nine times in ten (248 before this round, half a second before #66 was looked into); the group: 15 ms, 78 ms (588); letting go, 0.2 to 0.3 s, when what waited is drawn exactly.

Rooms put in by themselves, and views, are what is left of stage 4.

### Stage 4e: a plan of many floors side by side (#97)

A plan sent with a report (4 300 objects, 1 069 walls, 374 rooms, its floors laid out side by side over 260 m) was slow to work on. What was done, measured with `pnpm bench` on it:

- Its concrete's pattern was hidden by a colour of no opacity: 182 000 strokes laid, four in five of all the plan drew. A pattern of unseen strokes lays none (`unseenColor`).
- `roomAt` tried every space of the plan for every room, at each step: a box first, and the answer kept by the list of spaces. Rooms put in by themselves asked each room's space of every room (`held`).
- `dimensionFollowOps` placed every opening of the plan again whenever anything moved, for the sides of doors: only for a door or a window moved, and for a wall only when a dimension's end is within it.
- `paintOrder` filtered the strokes waiting past fills once for each fill: quadratic in the walls of a material. The canvas orders only what is near the view (ARCHITECTURE, "Canvas").
- The spaces of the plan worked out every wall's outline again: kept where nothing near changed (`outlinesOf`). The openings of the plan were all placed again: what each gave kept likewise (`lastIndexes`). Both check themselves under `checkDerived`.

| A step of, on that plan | before | now |
|---|---|---|
| dragging a dimension | 14 ms | 7 ms |
| dragging an object | 41 ms | 11 ms |
| dragging a wall | 118 ms | 36 ms |
| dragging everything | 445 ms | 161 ms |
| ordering the paint at each step, zoomed in (canvas) | 25 to 44 ms | 3 ms |

Left: the union of all the walls (Clipper, 12 ms a step of a wall dragged on that plan), made whole each time. Made only round what changed, it would have to know when a wall that moves closes a space reaching past what is looked at; not done. Dragging everything still moves every item's drawing (`shiftedItem`), and applies an operation per object.

### Measured at the end of this round (one computer)

| A step of | 100 flats, before | now | #66, before | now (release) |
|---|---|---|---|---|
| dragging a dimension | 2.6 ms | 2.4 ms | 483 ms | 2 ms (27 ms) |
| dragging an object | 47 ms | 19 ms | 557 ms | 21 ms (384 ms, the shade; in the editor the worker does it, 4b) |
| dragging a wall | 83 ms | 30 ms | 552 ms | 32 ms (383 ms, the shade; idem) |
| dragging everything | 93 ms | 94 ms | 578 ms | 112 ms (413 ms, the shade; idem) |

Dragging everything works out every outline again through the engine, which costs a little more than working them out directly; past `WHOLESALE` objects changed at once, the engine stops following each one's place, which brought it back level. The search for rooms put in by themselves was a fifth of each step on large plans, finding again the middle of every space; the middle is now kept by the space's shape (`middleOf`).
