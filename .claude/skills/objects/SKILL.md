---
name: objects
description: Draw or change an object that ships with OpenCalque (furniture, fixtures, appliances, trees, cars…) to one standard in all three of its views: its symbol on the plan, its elevations, and its solids in 3D. Then look at every view at several sizes and run the test that holds the views to one another before it ships. Use when adding or changing a parametric object in packages/warehouse/extensions or packages/ext-architecture, when a report says an object looks wrong or vanishes in a plan, an elevation or a 3D view, or when asked to make an object look better.
---

# Objects: the plan, the elevations and the 3D to one standard

An object is drawn three times, by three lists that nothing ties together: `draw` (the plan), `front` / `side` / `back` (the elevations) and `solids` (3D). Only one of them is in front of you while you write the object. The trees of #76 looked right on the plan and wrong in 3D, and had no `back`, so an elevation from behind drew them as a rectangle. This skill is the standard each view is held to, and the steps that make you look at all of them before anything ships.

Read the format first: `DeclarativeExtensionSchema` in `packages/core/src/declarative.ts` (for data), or `ParametricKind` in `packages/core/src/registry.ts` (for code). The rules in CLAUDE.md still apply: a parametric object, written as data when expressions can describe it, `mount` or a line in `walls.test.ts`, translations in every language.

## The standard

### Plan (`draw`): an architect's symbol, not a picture

- Draw what someone reading a plan at 1:50 or 1:100 expects to see: the outline, plus the one to three features that say what the object is. A bed has its pillows and a folded corner of the blanket, a basin its bowl and tap hole, a hob its rings, a tree its crown and trunk. Copy the conventions of manufacturers' CAD blocks and of Neufert, not a photograph.
- Line weights: the outline at the default weight (leave out `strokeWidth`), inner detail at `0.5`, nothing heavier. Walls are the heaviest lines on a plan, and furniture stays lighter than them.
- No colours and no fills. The layer gives the colour, and a closed shape already has a white backing. Write text only where convention puts a letter (electrical symbols).
- What is above the cut plane, about 1 m up, is dashed, as the wall cabinets are (`ABOVE` in `kitchen.ts`).
- A detail smaller than about 50 mm disappears at 1:100. Scale detail with the object, with a floor (`max(60, diameter * 0.04)`), and use the same floor in every view.
- Origin and axes follow the schema. Something that goes against a wall has its back at Y = 0 and its front towards +Y. Something sized by a frame uses `box` or `size`.
- The plan outline is also the object's 3D outline when it has no `solids` (its convex hull is extruded to `height`). So anything that pokes out of the outline also becomes mass: a blanket corner, a car mirror.

### Elevations (`front`, `side`, `back`): true size, flat

- Orthographic and true to size: no perspective and no shading, with the same weights as the plan. Y points down from the floor, so up is negative. On `side`, X runs from the back (0) to the front.
- They agree with the plan. `front` and `back` are as wide as the plan's X, and `side` as deep as its Y. All of them are as tall as the 3D. A tree's crown is as wide in elevation as on the plan.
- Something that stands free is seen from every side, so it needs a `front`, a `side` and a `back`; a view left out is drawn as a plain box. Something against a wall needs a `front` and a `side`.
- Draw the silhouette first, then the few lines that identify it: a unit's doors and handles, a bed's mattress and headboard, a car's wheels and windows.
- The 3D view also paints these drawings onto the faces of the solids (`drawingsOf` in `massing.ts`), so the lines of `front` show up in 3D as well.

### 3D (`solids`): plain massing

- 3D views are meant to stay plain, grey shading or lines. They are a clean base that is sent to an image model along with a description. What matters is the silhouette and the proportions. Add no colours, no textures and no leaves. Use `finish` only where the material reads at a glance: `dark` for a screen or a hob, `metal` for a tap, `glass` for a pane, `light` for what gives light (a shade, a lens, a strip), which glows and lights the room at dusk, in a cone when the slab has a `beam`. What hangs from the ceiling says `hangs`, its heights then measured from the ceiling (0 there, below negative).
- Give `solids` whenever the plan outline raised to `height` is the wrong shape: chairs, tables, beds, trees, cars, basins. A plain block is a fallback, not the goal.
- A round form is a stack of slices that lean with `upper`. Turn no more than 22.5° from one face to the next, around a ring (16 sides) and from slice to slice (8 slices for a half-turn): the line view draws a crease wherever faces turn more, and a ball of 6 slices shows as a stack of bands.
- Make each stack convex: no slice narrower than the line from the one under it to the one over it. A convex stack of one object casts its shadow as one outline (`stacked` in `sunlight.ts`); one with a waist casts one per slice. A cap flattened with `max(0.3, cos)` has such a waist; `0.3 + 0.7 * cos` does not.
- Keep an object under about 80 slabs: a drawing can hold hundreds of objects, and `massing` stops at 400 slabs per object. Measure the sun's shade on a garden of them (50 trees took 87 ms where the plain trees took 59) before adding more.
- The object stands on the floor. Something reaches 0 unless the object really hangs or rests on another (a wall cabinet, a worktop). Its parts touch: a trunk goes into its crown, and a body sits on its wheels.
- It stays inside the plan outline and is as tall as the elevations.

### Parameters: every size someone types is still that object

- Say what each parameter measures, in its label or the object's `description`: "Height" is to the very top, "Diameter" is the crown as the plan draws it. If a person can't predict what a parameter will change, it is wrong (#76: "I do not completely understand what it does").
- Every combination someone plausibly types must still be the same object in all three views. A tree may be a shrub (800 × 600), a column (1500 × 8000) or a wide one (8000 × 5000). Proportions that are fixed fractions of a single parameter break at those sizes: a trunk at 0.35 of the height puts a shrub on a 20 cm stick. Clamp with `min` and `max`, and apply the same clamps in every view.
- When the forms differ in kind (round, columnar or conical; a shrub with no trunk), give the object a `string` parameter with `options` rather than ship another object.
- Lengths have `unit: 'length'`. Defaults are real sizes, from manufacturers or Neufert.

### Keep it light

The format comes before new code. Add no new primitive or format field for a single object, no per-object case in a renderer (CLAUDE.md), no pictures or meshes, no colours. If something can't be done in the format and several objects would need it, ask the owner before adding it.

## The process

1. **Find the convention and the sizes.** Find how architects draw the object in plan and in elevation, and the sizes it really comes in. Write down three: small, typical and large. If a report triggered the work, also use the reporter's numbers in their unit. The report's environment gives their unit, so 600 in cm is 6000 mm.
2. **Write the three views together**, using the same expressions for the sizes they share.
3. **Look at it.** `pnpm objects <kind>` writes one PNG per row: defaults, smaller, larger, and stretched one way then the other. Each row shows the plan, the front, the side, the back and the 3D at a single scale. `--props key=value,key=value` (repeatable) adds rows at given sizes. Read every PNG and go through the checklist for each row. The 3D column is an axonometric of the slabs with faces sorted far to near, which is good for judging a silhouette. When in doubt, check it in the app.
4. **Run the test**: `pnpm vitest run packages/warehouse`. `views.test.ts` holds the views to one another at five sizes (elevations as wide as the plan, solids inside the plan and as tall as the elevation, a back for anything that stands free). `walls.test.ts` checks how the object meets walls. A new entry in `EXCEPT` must give a reason. A known fault listed there is a to-do: mend it and remove the entry, never add one to make your own object pass.
5. **Once in the app** (`pnpm dev:web`): put the object beside a wall, then add an elevation (`Shift+W`) and a viewpoint (`Shift+P`) on it. Check that what you saw in the PNGs is what the app draws.
6. **Ship it the way everything ships**: translations of every label, option and description in the extension's `translations`, a line in `CHANGELOG.md`, and `pnpm test`.
7. **Show the owner** the PNGs at the typical size and at one extreme when you hand the change over. They decide how it looks.

## Checklist, for each row

- [ ] The plan reads as the object at 1:100 without its label. Lines: outline at the default weight, detail at 0.5, no colour.
- [ ] Nothing pokes out of the outline that is not part of the object.
- [ ] Front, side and back are as wide as the plan, and as tall as each other and as the 3D.
- [ ] No plain box where a drawing belongs.
- [ ] In 3D it stands on the floor, nothing floats, nothing is missing, and the grey silhouette says what it is.
- [ ] At the extremes it is still the same object, and nothing vanishes or turns inside out.
