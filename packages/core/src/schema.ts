import * as z from 'zod'

// Zod otherwise probes for `eval` support, which trips the app's Content-Security-Policy.
z.config({ jitless: true })

export const FORMAT = 'opencalque'
/** What `format` was before the project was renamed. Such drawings are still read. */
export const FORMER_FORMAT = 'opencad'
export const FORMAT_VERSION = 19

const Id = z.string().min(1)

export const Vec2Schema = z.object({ x: z.number(), y: z.number() })

export const PatternSchema = z
  .object({
    kind: z
      .string()
      .describe(
        "Which pattern. Plain hatching: 'Lines', 'Cross', 'Dots'. Materials as sections draw them where they are cut: 'Concrete', 'Aggregate', 'Gravel', 'Sand', 'Earth', 'Stone', 'Steel', 'Glass', 'Wood', 'Zigzag' (insulation). Surfaces, as floors are seen from above and walls in elevation: 'Planks', 'Tiles', 'Bricks', 'Herringbone', 'Basketweave', 'Hexagons', 'Grass', 'Marble' (veins). 'None' for no pattern where one would otherwise be taken from a material. With \"family\", the preset its sizes came from.",
      ),
    spacing: z.number().positive().optional().describe('The size of one repeat of the pattern, in mm: the distance between its lines, the width of a plank, the height of a course of bricks. Each pattern has its own when not given.'),
    angle: z.number().optional().describe('Degrees its strokes are turned by. Each pattern has its own when not given.'),
    stroke: z.string().optional().describe('The colour of its strokes. A CSS colour or a shared colour reference.'),
    strokeWidth: z.number().positive().optional().describe('The weight of its strokes, in screen pixels as in a style. 0.6 when not given.'),
    opacity: z.number().min(0).max(1).optional().describe('How opaque its strokes are, from 0 (not at all) to 1 (the default), on top of the opacity of their colour.'),
    family: z
      .looseObject({ type: z.string() })
      .optional()
      .describe(
        "The pattern drawn, with its sizes in mm, in place of the preset \"kind\": {type: 'bond', length, height, offset} (bricks, tiles, planks), {type: 'herringbone', length, width}, {type: 'basketweave', size, pieces}, {type: 'hexagons', size}, {type: 'lines', gap, crossed?, dash?, space?}, {type: 'scatter', shape: 'stones'|'pebbles'|'concrete'|'dots', size, gap, seed}, each with an angle in degrees; or a picture laid in rows, {type: 'picture', asset: '<id of an asset>', width, height, offset (each row moved along by this part of a width), angle}, with \"kind\": 'Picture'. \"spacing\" and \"angle\" then say nothing.",
      ),
  })
  .describe('A pattern of strokes drawn over a fill, inside each closed shape: the hatching that tells a material, or a floor.')

export type Pattern = z.infer<typeof PatternSchema>


export const StyleSchema = z
  .object({
    stroke: z.string().optional().describe("CSS color of lines and text, or 'none'. Any colour property may instead be a shared colour, \"var(--<id>)\", or \"var(--layer)\": the colour of the node's layer."),
    strokeWidth: z.number().positive().optional().describe('Line weight in screen pixels (does not scale with zoom). On paper one pixel prints as 0.25 mm, so 2 is a 0.5 mm line.'),
    fill: z.string().optional().describe("CSS fill color, or 'none', a shared colour \"var(--<id>)\", or \"var(--layer)\" to fill with the colour of the node's layer."),
    pattern: PatternSchema.optional(),
    dash: z.array(z.number().positive()).optional().describe('Dash pattern in screen pixels.'),
  })
  .describe('Overrides the look of a node. Unset values fall back to the node kind, then the layer color.')

export const LayerSchema = z
  .object({
    id: Id,
    name: z.string(),
    order: z.string().describe('Fractional index such as "a0"; layers sort by plain string comparison of this key.'),
    visible: z.boolean().optional().describe('Defaults to true.'),
    locked: z.boolean().optional().describe('Defaults to false.'),
    color: z.string().optional().describe('Default stroke color of nodes on this layer.'),
  })
  .describe('A drawing layer: a named set of nodes that can be hidden, locked and colored together.')

export const AssetSchema = z
  .object({
    id: Id,
    mime: z.string().describe("Media type, e.g. 'image/jpeg'."),
    data: z.string().describe('The file contents, base64-encoded.'),
    width: z.number().positive().optional().describe('Width of the picture in pixels.'),
    height: z.number().positive().optional().describe('Height of the picture in pixels.'),
  })
  .describe('A binary file embedded in the document, referenced by image nodes.')

/** How a wall end is finished where it meets one other wall. */
export const WALL_JOINS = ['miter', 'round', 'bevel', 'through', 'butt', 'free'] as const
const join = z.enum(WALL_JOINS).optional()

export const SharedColorSchema = z
  .object({
    id: Id,
    name: z.string(),
    value: z.string().describe('A CSS color, e.g. "#2563eb".'),
  })
  .describe(
    'A named colour that belongs to the drawing. A stroke, a fill or a layer colour refers to it by writing "var(--<id>)" in place of a colour; changing the value here then changes everything that refers to it.',
  )
/**
 * The id of the default material: what walls are made of until they are given another. Walls of
 * no material take its fill and pattern; it is never referred to, cannot be removed, and need not
 * be there, walls then being white.
 */
export const DEFAULT_MATERIAL = 'default'

export const MaterialSchema = z
  .object({
    id: Id,
    name: z.string(),
    fill: z.string().optional().describe('The colour it is drawn in where it is cut, in a wall or a floor. A CSS colour or a shared colour reference. White when not given.'),
    pattern: PatternSchema.optional().describe('The pattern drawn over that colour: the hatching that tells the material.'),
  })
  .describe(
    'A material the drawing is built of: concrete, brick, insulation, plaster, a floor finish. It belongs to the drawing, as a shared colour does: walls and the floors of rooms refer to it by its id, are drawn in its colour and pattern, and are counted under its name. A wall or a floor of no material is not specified yet: a wall is drawn in white, a floor in the light tint of rooms.',
  )

export type Material = z.infer<typeof MaterialSchema>

export type SharedColor = z.infer<typeof SharedColorSchema>
export type WallEdge = z.infer<typeof WallEdgeSchema>

export const ModifierSchema = z
  .object({
    type: z.string().describe("The kind of modifier: 'crop', or one registered by an extension. Unknown kinds are kept and skipped."),
    enabled: z.boolean().optional().describe('Defaults to true. A modifier that is switched off stays in the list.'),
    params: z.record(z.string(), z.unknown()).optional().describe('Parameters of the kind. Missing ones use the kind defaults.'),
    frame: z
      .object({ x: z.number(), y: z.number(), rotation: z.number().optional(), flipX: z.boolean().optional(), scale: z.number().positive().optional() })
      .optional()
      .describe('Where the modifier sits on the drawing: positions among its parameters are relative to it. It follows the node when the node is moved, turned or scaled.'),
  })
  .describe(
    "A non-destructive change to how a node is drawn; the node itself is not altered. 'crop' shows only what is inside the rectangle that starts at its frame and has params.width and params.height.",
  )
export type Modifier = z.infer<typeof ModifierSchema>

/** How many kinds of problem a node may accept (`accepted`): there are about a dozen. */
export const MOST_ACCEPTED = 32

/** The longest title of a proposal kept with what it added or changed (`origin`). */
export const ORIGIN_TITLE_MAX = 200

const OriginMarkSchema = z.object({
  by: z.string().max(64).describe("Who proposed it: 'assistant' for the editor's assistant."),
  at: z.string().max(40).describe('When the person approved it, as an ISO 8601 date and time.'),
  title: z.string().max(ORIGIN_TITLE_MAX).optional().describe('The title of the proposal, as the person saw it.'),
})

/** Who added a node, and who last changed it, when either was a proposal of the assistant the person approved. */
export const OriginSchema = z
  .object({ added: OriginMarkSchema.optional(), changed: OriginMarkSchema.optional() })
  .describe('Written by the editor when the person approves a proposal of its assistant: who added the node and who last changed it. Never write it: it is set by the app alone, and copies leave it out.')
export type Origin = z.infer<typeof OriginSchema>

/** How a closed shape or a room counts in a table of areas (`countedAreas`). */
const counted = z.enum(['add', 'less']).optional().describe("Lists its area in the tables of 'areas': 'add' adds it, 'less' takes it away. Left out, it is not listed.")

const base = {
  id: Id,
  name: z.string().optional(),
  parent: Id.nullable().describe('Id of the page, component or group this node is directly inside. Null for pages and components.'),
  order: z
    .string()
    .describe('Fractional index giving the z-order among siblings (plain string comparison, later = on top). A key of the fractional-indexing package, such as "a0", "a1" or "a0V"; leave it out when adding a node to put it on top.'),
  layer: Id.optional().describe('Id of the layer the node is on. A node inside a component has none: what a component holds is drawn on the layer of each of its instances.'),
  visible: z.boolean().optional().describe('Defaults to true.'),
  locked: z.boolean().optional().describe('Defaults to false.'),
  style: StyleSchema.optional().describe('Overrides the look of a node. Unset values fall back to the node kind, then the layer color. An instance has none: it looks as its component is drawn.'),
  modifiers: z
    .array(ModifierSchema)
    .optional()
    .describe('Modifiers applied to what this node draws, one after the other in this order. On a group or an instance they apply to everything it holds.'),
  meta: z.record(z.string(), z.unknown()).optional().describe('Free-form data for extensions and tools.'),
  accepted: z
    .array(z.string())
    .max(MOST_ACCEPTED)
    .optional()
    .describe(
      "The kinds of problem the drawing's check reports (check_drawing: 'fixed-off-wall', 'object-too-high'…) that the person said are meant here, with Ignore in the editor's Problems panel: a problem is not reported when every node it names accepts its kind. Set by the person only: never add a kind to silence a problem an edit made.",
    ),
  origin: OriginSchema.optional(),
}

const rotation = z.number().optional().describe('Degrees, clockwise on screen.')

/** How many columns and rows of its mosaic a piece may cover at most. */
export const MOSAIC_MAX_SPAN = 12
/** How many columns a mosaic may have at most. */
export const MOSAIC_MAX_COLUMNS = 12
/** How many rows a mosaic may be given at most (`rows`); what it holds may take more. */
export const MOSAIC_MAX_ROWS = 12
/** The lowest row a piece of a mosaic may be put in (`cell.row`). */
export const MOSAIC_LAST_ROW = 100

const cell = z
  .object({
    columns: z.number().int().min(1).max(MOSAIC_MAX_SPAN).optional().describe('How many columns of the mosaic it covers. Defaults to 1.'),
    rows: z.number().int().min(1).max(MOSAIC_MAX_SPAN).optional().describe('How many rows of the mosaic it covers. Defaults to 1.'),
    column: z.number().int().min(1).max(MOSAIC_MAX_COLUMNS).optional().describe('The column it starts in, 1 the first on the left, with "row": its place, kept even with empty places before it. Without them, it takes the first place free, in its order among the others.'),
    row: z.number().int().min(1).max(MOSAIC_LAST_ROW).optional().describe('The row it starts in, 1 the top one, with "column".'),
    fit: z
      .enum(['fill', 'fit'])
      .optional()
      .describe("For a picture: 'fill' (the default) covers its cell, the picture cropped to it (\"crop\"); 'fit' shows all of it, as large as the cell holds. A 3D view always takes the shape of its cell; an elevation, a section or a plan view is drawn whole, as large as its cell holds."),
  })
  .optional()
  .describe('Its place in the mosaic that holds it (its parent, a "mosaic"): where it is, how many columns and rows it covers, and how it fits there. Kept, and unused, out of a mosaic.')
const font = z.string().optional().describe("CSS font family, e.g. 'serif'. Defaults to the system sans-serif.")

export const DIMENSION_MARKERS = ['tick', 'arrow', 'open-arrow', 'dot', 'none'] as const
const marker = z.enum(DIMENSION_MARKERS).optional().describe("Symbol at this end of the dimension line. Defaults to 'tick'.")
const tip = z.enum(DIMENSION_MARKERS).optional()
const markerSize = z.number().positive().optional().describe('Length of the end symbols in mm. Defaults to 150.')
/** The paths an annotation's leader can take. */
export const LEADER_SHAPES = ['curve', 'straight', 'elbow'] as const
/** Which ends of a grid line carry its bubble. */
export const GRIDLINE_BUBBLES = ['start', 'end', 'both', 'none'] as const
/** The most parts the drawing's grid divides its main squares into (`settings.grid.divisions`). */
export const GRID_DIVISIONS = 100
/**
 * What a link says of the two objects it joins: 'control', that the first controls the second (a
 * switch and the light it turns on, however the order reaches it: a wire, a radio, a bus); 'run',
 * that a cable or a pipe goes from one to the other.
 */
export const LINK_ROLES = ['control', 'run'] as const

/** The look of a dimension: everything about it but where it is and what it says in place of its length. A dimension style may define any of it. */
const dimensionLook = {
  startMarker: marker,
  endMarker: marker,
  markerSize: z.number().positive().optional().describe('Length of the end markers in mm. Defaults to 100.'),
  extension: StyleSchema.pick({ stroke: true, strokeWidth: true, dash: true })
    .optional()
    .describe('Look of the two extension lines. Unset values follow the dimension line.'),
  extensionGap: z.number().nonnegative().optional().describe('Gap in mm between a measured point and its extension line. Defaults to 0.'),
  size: z.number().positive().optional().describe('Text size in mm. Defaults to 150.'),
  font,
  textColor: z.string().optional().describe('Defaults to the color of the dimension line.'),
  textPosition: z.enum(['above', 'center', 'below']).optional().describe("Where the text sits relative to the dimension line. Defaults to 'above'."),
  textRotation: z.enum(['aligned', 'horizontal']).optional().describe("Defaults to 'aligned' (along the dimension line)."),
  verticalText: z
    .enum(['up', 'down'])
    .optional()
    .describe(
      "Which way text along a vertical dimension line reads: 'up', from bottom to top, read with the head turned to the left or from the right-hand side of the sheet (as ISO 129 asks); 'down' (the default), from top to bottom, read with the head turned to the right. A line within a degree of vertical counts as vertical; text along any other line reads from below.",
    ),
  unit: z.enum(['mm', 'cm', 'm', 'in', 'ft', 'ft-in', 'din']).optional().describe("Unit the measured value is shown in. Defaults to 'mm'. 'ft-in' writes feet and inches with a fraction, as 7' 6 1/2\". 'din' (version 13) writes it as German plans do (DIN 1356-1): in metres from 1 m, in centimetres below, the millimetres raised, as 2,01⁵ or 36⁵, \"decimals\" and \"showUnit\" saying nothing. Coordinates stay in mm whatever this is."),
  fraction: z.number().int().positive().optional().describe("With unit 'ft-in': the fraction of an inch the value is rounded to, as its lower number (2, 4, 8, 16, 32). Defaults to 16."),
  decimals: z.number().int().min(0).max(6).optional().describe('Decimal places. Defaults to 0 for mm, 1 for cm and in, 2 for m and ft.'),
  showUnit: z.boolean().optional().describe('Append the unit to the value.'),
  decimal: z.enum(['.', ',']).optional().describe("The decimal separator of the value, in place of the drawing's (\"settings\"). Left out, the drawing's."),
  openingHeight: z
    .boolean()
    .optional()
    .describe('When it measures a door or a window across its width (its ends on the two sides of the opening), the height of the opening is written on the other side of the line, in the same unit: 1,01 over 2,11, as DIN 1356-1 has it. Defaults to false.'),
}

export const DimensionStyleSchema = z
  .object({
    id: Id,
    name: z.string(),
    style: StyleSchema.pick({ stroke: true, strokeWidth: true, dash: true }).optional().describe('The dimension line and its end markers, as the "style" of a dimension.'),
    ...dimensionLook,
  })
  .describe(
    'A way of drawing dimensions that belongs to the drawing. It holds the properties of a dimension that it gives a value to, under the same names, and only those. A dimension refers to it by "dimensionStyle" and takes what it defines; a value the dimension gives itself wins, and what the style leaves out stays the dimension\'s own.',
  )

export type DimensionStyle = z.infer<typeof DimensionStyleSchema>
export type DimensionStyleProperty = Exclude<keyof DimensionStyle, 'id' | 'name'>
/** What a dimension style can define for its dimensions: the properties of a dimension that make its look. */
export const DIMENSION_STYLE_PROPERTIES = Object.keys(DimensionStyleSchema.shape).filter((key) => key !== 'id' && key !== 'name') as DimensionStyleProperty[]

/** One line of a wall's outline: whether it is drawn, and its own colour, weight and kind of line over the wall's. */
export const WallEdgeSchema = z.object({
  show: z.boolean().optional(),
  stroke: z.string().optional().describe('A CSS colour or a shared colour reference.'),
  strokeWidth: z.number().positive().optional().describe('In screen pixels, as in a style.'),
  dash: z.array(z.number().positive()).optional().describe('Dash pattern in screen pixels, as in a style.'),
})

/**
 * What the other levels show of what they hold, the same for all: the categories shown
 * ('structure': walls, dividers, columns, lintels, roofs; 'openings': doors and windows; 'floors':
 * rooms and stairs; 'objects': furniture and the rest; 'notes': texts, dimensions, marks; 'lines':
 * lines, shapes and pictures), or null for what is shown when nothing says.
 */
const levelShows = z.array(z.string().max(20)).max(10).nullable().optional()

/**
 * What the page's 3D shows, as the editor last showed it (navigation, as where its eye is): how
 * opaque each level, counted from the level shown, whether closed by its ceilings and roofs, how far
 * apart the levels are, and whether their plans are laid on their floors.
 */
const view3dShows = {
  closed: z.boolean().optional().describe('true shows the ceilings and roofs of the level shown, closed; left out, it is open above, to see into the rooms from above. The other levels as "others" says.'),
  below: z
    .array(z.number().min(0).max(1))
    .max(200)
    .optional()
    .describe('How opaque it shows each level under the one shown, the nearest first, from 0 (not shown) to 1 (solid); between, seen through. A level past the end of the list is not shown. Left out, none: the level shown alone.'),
  above: z.array(z.number().min(0).max(1)).max(200).optional().describe('How opaque it shows each level over the one shown, the nearest first, as "below". Left out, none.'),
  spread: z.number().min(0).max(1e5).optional().describe('How far apart it spreads the levels, in mm, as a viewpoint does ("spread" in its "levels" modifier).'),
  plans: z.boolean().optional().describe('true lays the plan of the level shown flat on its floor. The other levels as "others" says.'),
  shows: levelShows.describe("What it shows of the level shown: a list of 'structure', 'openings', 'floors', 'objects'. Left out, or null, everything. The other levels as \"others\" says."),
  others: z
    .object({
      shows: levelShows.describe('What it shows of the other levels it shows, as "shows". Left out, as the level shown.'),
      closed: z.boolean().optional().describe('Their ceilings and roofs, as "closed". Left out, as the level shown.'),
      plans: z.boolean().optional().describe('Their plans laid flat on their floors, of those shown solid, as "plans". Left out, as the level shown.'),
    })
    .optional()
    .describe('How it shows the levels other than the one shown, each set otherwise than for the level shown. Left out, as the level shown.'),
}

/** The picture a page or a level is listed with (format 17): only for finding it, never drawn. */
const pageIcon = z
  .string()
  .max(40)
  .optional()
  .describe(
    'The picture the list of pages shows beside it, by name: page, building, house, floor, roof, site, garden, interior, kitchen, bathroom, bedroom, garage, office, shop, details, furniture, mood, map. Left out, a page is shown as a sheet, one with levels as a building, a level as a floor. Never drawn.',
  )

/** How many networks one object may be on. */
export const MAX_NETWORKS_OF_NODE = 16

export const NodeSchema = z
  .discriminatedUnion('type', [
    z
      .object({
        ...base,
        type: z.literal('page'),
        icon: pageIcon,
        wallHeight: z.number().positive().optional().describe('How high the walls of this page stand, in mm, unless a wall gives its own. Used to measure wall faces; nothing is drawn with it.'),
        north: z
          .number()
          .min(-360)
          .max(360)
          .optional()
          .describe("Which way true north is on this page's plan, in degrees clockwise from up: 90 when north is to the right. Where the sun shines from (\"sun\") depends on it. Left out, 0: north is up."),
        view3d: z
          .object({
            a: Vec2Schema.optional().describe('Where the eye of its 3D stands, in mm on the plan.'),
            b: Vec2Schema.optional().describe('A point on the plan it looks towards.'),
            eyeHeight: z.number().min(-1e5).max(1e6).optional().describe('How high the eye is, in mm over the floor of the lowest level (of the page, without levels).'),
            pitch: z.number().min(-90).max(90).optional().describe('How far it looks up (positive) or down, in degrees.'),
            fov: z.number().min(1).max(170).optional().describe('How many degrees it sees across.'),
            ...view3dShows,
          })
          .optional()
          .describe(
            "The page seen in 3D in the editor, in place of its plan, as it was when the drawing was saved: where the eye was, one for the page whatever level is shown, and what it showed. Left out, it looks at all the page holds, from above at an angle, the level shown alone. Not printed: a viewpoint (\"camera\") is what puts a 3D view on a sheet.",
          ),
        faint: z
          .object({
            below: z.array(z.number().min(0).max(1)).max(200).optional().describe('How opaque each level under the one shown is drawn, the nearest first, from 0 (not drawn) to 1. Left out, [0.3]: the level just under it alone.'),
            above: z.array(z.number().min(0).max(1)).max(200).optional().describe('How opaque each level over the one shown is drawn, the nearest first. Left out, none.'),
            shows: levelShows.describe("What the levels drawn faint draw of what they hold, the same for all: a list of 'structure', 'openings', 'floors', 'objects', 'notes', 'lines'. Left out, or null, all but 'objects' and 'notes'."),
          })
          .optional()
          .describe('Which other levels the plan of a level draws faint under it in the editor, and how faint, as it was when the drawing was saved: counted from the level shown, whichever it is. Never printed.'),
      })
      .describe('A drawing sheet. Top-level container.'),
    z
      .object({
        ...base,
        type: z.literal('component'),
        description: z.string().optional(),
        height: z.number().positive().optional().describe('How tall what it holds stands on the floor, in mm: a bed, a wardrobe. Elevations draw its placements in front of the face they look at as boxes this tall; without it, they leave them out.'),
        sheet: z
          .object({ width: z.number().positive(), height: z.number().positive() })
          .optional()
          .describe(
            'Makes the component what is on every sheet of the drawing: a title, a logo, a north arrow. It is the size, in millimetres of real paper, of the sheet its children are drawn on (297 × 210 for an A4 lying), from that sheet\'s top-left corner. Every paper draws them over itself at its own scale, each kept at its distance from the corner of the sheet it is nearest to, so a sheet of another size has them in its own corners. In their texts, {sheet}, {scale}, {format}, {page}, {project} and the other fields are filled in for each sheet. A drawing has one such component; a paper that is "plain" leaves it out.',
          ),
        titleBlock: z
          .boolean()
          .optional()
          .describe(
            "Makes the component the drawing's own title block. true: every paper that has a \"titleBlock\" draws what it holds, in millimetres of real paper, in the bottom right corner inside its border, in place of the block the app lays out. false: kept, but not in use. In its texts, {project}, {client}, {address}, {author}, {sheet}, {page}, {scale}, {format}, {date}, {number} and {revisions} say the entries of each sheet. A drawing has one such component.",
          ),
      })
      .describe('A reusable definition. Its children are drawn wherever an instance references it.'),
    z
      .object({
        ...base,
        type: z.literal('group'),
        opacity: z
          .number()
          .min(0)
          .max(1)
          .optional()
          .describe('How opaque everything in the group is drawn, from 0 (not at all) to 1, on top of the opacity of each thing and of the groups around it. Defaults to 1.'),
      })
      .describe(
        'Several nodes treated as one object: selected, moved and stacked together. It has no geometry; the nodes whose parent is this group keep their own coordinates. Groups can be nested.',
      ),
    z
      .object({
        ...base,
        type: z.literal('level'),
        icon: pageIcon,
        height: z
          .number()
          .min(1)
          .max(1e5)
          .describe(
            "How high it stands from its floor to the underside of the slab of the level above, in mm (2700 for 2.70 m): with no \"slab\" on the level above, to its floor. The floor of each level is this over the floor of the one under it, plus its own \"slab\", so making a level taller raises every level over it. Walls with no height of their own stand from its floor to the underside of the slab above: this height.",
          ),
        slab: z
          .number()
          .min(0)
          .max(1e5)
          .optional()
          .describe('How thick the slab it stands on is, in mm (200 for 20 cm), under its floor: its floor is that much over the top of the level under it. On the lowest level it is under the ground and raises nothing. The level makes this slab by itself, under its walls and every space they close, out to their outer faces (not where a slab is drawn on it, nor over a room of the level under it open to the sky); slabs drawn on it with no thickness of their own are this thick. 0 when left out: no slab.'),
        ceiling: z
          .number()
          .min(1)
          .max(1e5)
          .optional()
          .describe('How high the ceilings of its rooms are over its floor, in mm, at most its "height": lower leaves a void up to the slab above (a suspended ceiling). A room may give its own. Left out, as high as "height".'),
      })
      .describe(
        'A storey of the building drawn on a page, whose parent is always that page. Levels go from the lowest up, in their order, the lowest at 0 (a basement or a crawl space is a level under the others). It holds the plan of that floor (walls, rooms, doors, furniture), drawn in the coordinates of the page: its walls join only walls of the same level and close only its own rooms. Views and the 3D raise each level to its floor, from whichever level they are on. A page that has levels holds only levels.',
      ),
    z
      .object({ ...base, type: z.literal('line'), a: Vec2Schema, b: Vec2Schema, startMarker: tip.describe("Symbol at a. Defaults to 'none'."), endMarker: tip.describe("Symbol at b. Defaults to 'none'."), markerSize })
      .describe('A straight line from a to b, optionally with an arrow or another symbol at either end.'),
    z
      .object({
        ...base,
        type: z.literal('polyline'),
        counted,
        points: z.array(Vec2Schema).min(2),
        closed: z.boolean().optional(),
        smooth: z
          .union([z.boolean(), z.literal('spline')])
          .optional()
          .describe("true: drawn as a curve flowing through the points instead of straight segments. 'spline' (version 7): the points are the control points of a curve they pull (a clamped cubic B-spline): it starts on the first and ends on the last, passing near the others; closed, it loops through none."),
        startMarker: tip.describe("Symbol at the first point of an open polyline. Defaults to 'none'."),
        endMarker: tip.describe("Symbol at its last point. Defaults to 'none'."),
        markerSize,
      })
      .describe('A line through several points; closed, it is a polygon.'),
    z
      .object({
        ...base,
        type: z.literal('rect'),
        counted,
        x: z.number(),
        y: z.number(),
        width: z.number().nonnegative(),
        height: z.number().nonnegative(),
        rotation,
      })
      .describe('Rectangle with its top-left corner at (x, y), rotated around that corner.'),
    z
      .object({
        ...base,
        type: z.literal('room'),
        counted,
        x: z.number(),
        y: z.number(),
        size: z.number().positive().optional().describe('Size of the name and area written at (x, y), in mm. Defaults to 250.'),
        showArea: z.boolean().optional().describe('Whether the floor area is written under the name. Defaults to true.'),
        open: z.boolean().optional().describe('true: open to the sky (a courtyard, a terrace between walls): it has no ceiling, in 3D views and for the sun, which lights its floor, and no slab of the level over it covers it, its own floor or one drawn. Every other space walls close has one, a room named there or not. Defaults to false.'),
        ceiling: z
          .union([z.number().min(1).max(1e5), z.literal('slab')])
          .optional()
          .describe("What is over it, unless it is \"open\": a number is a false ceiling that high over its floor, in mm (2200 for a bathroom at 2.20 m); 'slab', no false ceiling, the slab of the level over it (on a plan of no level, the tops of its walls). Left out, as its level's \"ceiling\" says: a false ceiling at that height when it is under the level's \"height\", else the slab."),
        showPerimeter: z.boolean().optional().describe('Whether how far it is round the floor (along the faces of its walls, doors included) is written under the name and area, in m or ft as the drawing settings say. Defaults to false.'),
        showSize: z.boolean().optional().describe('Whether how long and how wide the floor is (the sides of the smallest rectangle round it, the one nearer level on the page first) is written under the name, area and perimeter, as "3.60 × 4.20 m", in m or ft as the drawing settings say. Defaults to false.'),
        system: z.enum(['metric', 'imperial']).optional().describe("'imperial' writes the floor area in square feet, 'metric' in square metres, in place of the drawing's \"settings\". Left out (as it should be), the drawing's."),
        decimal: z.enum(['.', ',']).optional().describe("The decimal separator of the area, in place of the drawing's \"settings\". Left out (as it should be), the drawing's."),
        material: Id.optional().describe('The id of the material its floor is made of, among the document\'s "materials": the floor takes its colour and pattern, unless the room gives its own in "style", and is counted under it.'),
      })
      .describe(
        'A room: the space enclosed by the walls and dividers around the point (x, y), which is also where its name and area are written. Its outline is not stored: it is found from the walls each time, so it follows them. Give it a "name". style.fill colours the floor and style.pattern covers it (tiles, planks); style.stroke is the colour of the name and area. If the walls around the point do not close, only the name is drawn.',
      ),
    z
      .object({
        ...base,
        type: z.literal('table'),
        x: z.number(),
        y: z.number(),
        schedule: z
          .string()
          .describe(
            "What it counts, which is worked out again each time it is drawn: 'objects' (each component and each kind of parametric object, with how many are placed), 'floors' (the floor area of each material), 'rooms' (each room and its area), 'walls' (the walls by material and thickness: how many, length, face and volume), 'openings' (doors and windows by kind and size), 'breakthroughs' (each opening and slot through a wall, a ceiling or a floor, by its number: its type, sizes, depth, underside height and level), 'areas' (each shape and room marked by its \"counted\", added or taken away, with their total), 'controls' (each switch, dimmer, push button, detector or thermostat with what its control links say it controls), 'circuits' (each circuit of the consumer unit, from the drawing's \"networks\": its use, breaker, cable, RCD, points, power and what NF C 15-100 finds wrong; the power balance in its total) or 'diagram' (the single-line diagram of the consumer unit: its RCDs and the circuits under each, drawn rather than listed). An unknown one draws an empty table.",
          ),
        title: z.string().optional().describe('Written above the table.'),
        columns: z
          .array(z.string())
          .optional()
          .describe("The fields shown, in order. Left out, the schedule's usual ones. Fields: objects: symbol (each drawn as it is on the plan), name, count; floors: material, rooms, area; rooms: name, material, area; walls: material, thickness, count, length, area, volume; openings: kind, width, height, count; areas: name, calculation (the sides of a rectangle, the radius of a circle), area; controls: symbol, name, controls; circuits: circuit, name, use, rcd, rating, cable, points, power, remarks."),
        labels: z
          .record(z.string(), z.string())
          .optional()
          .describe("The words the table is written with, by field (the heading of its column), and 'total' (the last row) and 'none' (what stands for no material or no type). Left out, English ones."),
        size: z.number().positive().optional().describe('Text size in mm. Defaults to 200.'),
        source: Id.optional().describe('The id of the page whose contents it counts. Defaults to the page it is on.'),
        totals: z.boolean().optional().describe('Whether a last row adds up the columns that can be added up. Defaults to true.'),
        rowsPerBlock: z
          .number()
          .positive()
          .optional()
          .describe('At most this many rows of things counted one under the other: the next ones go into a block beside it, with the headings again, and so on, the total at the end of the last. Left out, all in one block.'),
        only: z
          .array(z.string())
          .optional()
          .describe(
            "The rows shown, by their keys; the others are left out of the table and its total, and what comes on the plan later is not shown. Keys: objects 'component:<id>', or for a parametric object 'parametric:' then its kind and every one of its parameters, defaults filled in, as JSON with its keys in order ('parametric:arch.radiator {\"length\":800,...}': a model with other parameters is another row); floors 'material:<id>' ('material:' for the floors of no material); rooms 'room:<id>'; walls 'material:<id>' and the thickness in mm, as 'material:brick 200' ('material: 200' for the default material); openings the kind, then width and height in metres, as 'arch.door 0.9 2.1', whatever the table's units; breakthroughs 'breakthrough:<id>' of the object; areas 'area:<id>' of the shape or room; controls 'control:<id>' of the switch; circuits 'circuit:<id>' of the network. Left out, every row.",
          ),
        decimal: z.enum(['.', ',']).optional().describe("The decimal separator of its numbers, in place of the drawing's \"settings\". Left out (as it should be), the drawing's."),
        system: z.enum(['metric', 'imperial']).optional().describe("'imperial' gives lengths in feet, areas in square feet, volumes in cubic feet and thicknesses in inches, in place of the drawing's \"settings\". Left out (as it should be), the drawing's."),
        language: z.string().optional().describe('The language code its rows are named in where they take a name from an extension, as "fr".'),
        by: z
          .enum(['room'])
          .optional()
          .describe(
            "'room', for a table of 'objects': its count split into a column for each named room of the page (by name), one for what stands in no room when some does, and the total: the quantities by room handed to an installer. Its words: 'outside' in labels names the column of what is in no room.",
          ),
      })
      .describe('A table of quantities placed on the drawing, its top-left corner at (x, y): what is on a page, counted and measured, and kept up to date as the drawing changes.'),
    z
      .object({
        ...base,
        type: z.literal('camera'),
        a: Vec2Schema.describe('Where the eye is on the plan: where whoever looks stands.'),
        b: Vec2Schema.describe('A point it looks towards, level: sets only the way it looks, however far it is.'),
        fov: z.number().min(10).max(150).optional().describe('How wide it sees, from its left edge to its right, in degrees. Defaults to 70.'),
        eyeHeight: z.number().nonnegative().optional().describe('How high above the floor the eye is, in mm. Defaults to 1500.'),
        pitch: z.number().min(-60).max(60).optional().describe('How far it looks up (positive) or down (negative) from level, in degrees. Defaults to 0: level, vertical lines staying vertical.'),
        page: Id.optional().describe('The id of the page whose plan it looks at, when its view is shown on another page (where this node is). Left out, the plan of the page it is on.'),
        sun: Id.optional().describe('The id of the sun ("sun") its view is lit by, among those on the plan it looks at. Left out, or one that is not there, the first on that plan; with none, a soft light of its own.'),
        fixed: z.boolean().optional().describe('true keeps where it stands and the way it looks: in the editor, dragging in its view or the wheel over it does not move it, nor does dragging its eye on the plan. Its values set here still change it. Left out, free.'),
        mark: z.boolean().optional().describe('false leaves its camera off the plan (the dot and the lines of what it sees, never printed), its view still shown in its frame. Shown when left out.'),
        frame: z
          .object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive().optional() })
          .optional()
          .describe('Where its view is on the page, in mm: the top left corner of the box, its width and its height, which give the shape of its picture (left out, 9/16 of its width). The editor draws the view there; printed and exported, it is its picture ("picture"). Left out, beside the plan, and not printed.'),
        picture: Id.optional().describe('The id of an asset holding the picture of its view as the editor last drew it (refreshed when the drawing is saved or exported): what prints and exports in its frame, and what shows it where the view cannot be drawn. Kept by the editor; left out, nothing is printed in its frame.'),
        cell,
      })
      .describe(
        'A viewpoint: someone standing at a, looking towards b (level, or tilted up or down by pitch), as a photograph of the room would be taken. Drawn on the plan as a dot and the lines of what it sees (unless mark is false); the editor shows the view it takes of the walls, doors, windows and furniture, raised to their heights, as a picture to give an image model with a description of what is in view.',
      ),
    z
      .object({
        ...base,
        type: z.literal('sun'),
        x: z.number(),
        y: z.number(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("The day, as 'YYYY-MM-DD': '2026-06-21'."),
        time: z.string().regex(/^\d{1,2}:\d{2}$/).describe("The hour on the clocks of the site (its time zone, summer time included), as 'HH:MM': '15:30'."),
        radius: z.number().positive().optional().describe('How large the circle of the sky it draws is, in mm, from (x, y). Defaults to 2000.'),
        size: z.number().positive().optional().describe('The size of the hours written along its path, in mm, and of N in proportion. Left out, in proportion to its radius.'),
        reach: z.number().min(0).max(4).optional().describe('How far its shade reaches, times as far as the sun at that moment casts it: the sun is drawn that much lower (more) or higher (less), on the plan and in 3D views, the patches of sun through the openings going with it; 0 is the sun overhead, each shadow under what casts it. Defaults to 1, the shade of the real sun.'),
        shadows: z.boolean().optional().describe('false leaves out the shade and the sunlit floors it draws on the plan. Drawn when left out.'),
        shade: z.string().optional().describe('The colour of the shade it draws on the plan, see-through when written with eight hex digits (its last two the opacity). Left out, a see-through grey-blue.'),
        sunlit: z.string().optional().describe('The colour of the floors it lights through the doors and windows, see-through as the shade is. Left out, a see-through yellow.'),
      })
      .describe(
        "The sun at a moment: on the plan of its page, the sky round (x, y) as seen from above (the horizon its circle, north as the page says, the day's path of the sun with its hours, the sun where it is at that hour), and the shade it casts of the walls, ceilings and objects raised to their heights, with the floors it lights through the doors and windows. Where the building is, its latitude, longitude and time zone, is the drawing's (\"settings\", site). A viewpoint looking at the page is lit by it. There may be several, one for each moment compared; each draws its own shade.",
      ),
    z
      .object({
        ...base,
        type: z.literal('elevation'),
        a: Vec2Schema.describe('Where its line starts on the plan: the left end of the view.'),
        b: Vec2Schema.describe('Where its line ends: the right end of the view.'),
        depth: z.number().nonnegative().optional().describe('How far beyond its line it sees, in mm: its far side, which lies on the face of the wall for an elevation of it. Defaults to 6000.'),
        page: Id.optional().describe('The id of the page whose plan it looks at, when it is drawn on another page. Left out, the plan of the page it is on.'),
        x: z.number(),
        y: z.number(),
        scale: z.number().positive().max(20).optional().describe('How much larger than the plan it is drawn, about (x, y): 2 draws it twice as large (at 1:50 on a sheet at 1:100). Its dimensions still say the real lengths. Defaults to 1.'),
        marker: z.boolean().optional().describe('false leaves its marker off the plan (the printed symbol at the middle of its line, pointing the way it looks, with its number). Shown when left out.'),
        walls: z.boolean().optional().describe('false leaves out the walls in front of the faces it sees, to see all of them: those its line cuts, and those in the way (a wall at an angle within what it sees). Shown when left out, all plain grey.'),
        cell,
      })
      .describe(
        "An elevation or a section: a cut along its line on the plan, from a to b, seen from the right of that line (as it runs from a to b, which is below a line drawn from left to right, since Y grows downward), so that a is on the left of the view, looking beyond it up to depth; drawn from the plan each time it is drawn, at (x, y), the point of the floor under a, heights going up from there. What the line crosses is drawn cut through (walls, above and below the doors and windows they are cut at); beyond it, up to depth, the faces turned towards it with their doors, windows and what is fixed on them at its height, the furniture, and the walls in the way. A line whose far side (depth beyond it) lies on the face of a wall makes an elevation of that wall, and follows the wall when the wall changes: usually 1000 in front of the face, with depth 1000. One across the plan makes a section. The line is shown on the plan in the editor, to place it, and never printed; an elevation (a line that crosses no wall) is marked on the plan by a printed symbol at the middle of its line, a circle with a triangle pointing the way it looks and the number its name ends with. Moving the view moves where it is drawn; moving it with the walls it looks at moves its line too. It holds what is drawn on it as its children (dimension, text, annotation, line, polyline, rect, ellipse), in its own coordinates: x along its line from a, y up from its floor (negative), in mm of the plan, drawn at (x, y) and its scale, so that a dimension says the real length.",
      ),
    z
      .object({
        ...base,
        type: z.literal('planview'),
        area: z
          .object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() })
          .describe('The part of the plan it shows, in mm on the plan it looks at: the top left corner of a rectangle, its width and its height.'),
        page: Id.optional().describe('The id of the page whose plan it looks at, when it is drawn on another page. Left out, the plan of the page it is on.'),
        x: z.number(),
        y: z.number(),
        scale: z.number().positive().max(20).optional().describe('How much larger than the plan it is drawn: 2 draws it twice as large (at 1:50 on a sheet at 1:100), 0.5 half as large. Defaults to 1.'),
        cell,
      })
      .describe(
        'A plan view: the part of a plan inside its area, drawn elsewhere with its top left corner at (x, y), scale times as large: an enlarged plan of a kitchen beside the whole plan, or the plan of another page on a sheet. It is drawn from the plan each time it is drawn (walls, rooms, doors, windows, objects, dimensions and notes, cut to the area; the views, papers and mosaics on that plan are left out), so it changes with the plan. It holds its own notes and dimensions (dimension, text, annotation, line, polyline, rect, ellipse), in the coordinates of the plan it shows, so that they stay on what they point at: drawn in it only, over what it shows, not on the plan. Its "layers" modifier ({ type: "layers", params: { layers: { <layer id>: true, false or "faded" } } }) shows, hides or fades (light grey, under what is shown whole) layers in it only, the others shown as on the plan; elevations, sections and viewpoints take one too. The outline of its area is shown on the plan in the editor, to place it, and never printed.',
      ),
    z
      .object({
        ...base,
        type: z.literal('autodimensions'),
        fixed: z.boolean().optional().describe('false leaves out the row of what is fixed on the face (sockets, switches, wall cabinets), from the start of the view to each. Shown when left out.'),
        pieces: z.boolean().optional().describe('false leaves out the row of the sides of the doors, windows and what stands in front (furniture, kitchen units), one after the other along the floor. Shown when left out.'),
        overall: z.boolean().optional().describe('false leaves out the face from end to end and its height. Shown when left out.'),
        heights: z.boolean().optional().describe('false leaves out the heights: of what is fixed on the face, and of a door\'s or window\'s sill and top. Shown when left out.'),
        dimensionStyle: Id.optional().describe('The id of the dimension style they are drawn in (a key of the drawing\'s "dimensionStyles"). Left out, the drawing\'s default.'),
        unit: z.enum(['mm', 'cm', 'm', 'in', 'ft', 'ft-in', 'din']).optional().describe("Unit their values are shown in, unless their dimension style gives one ('din' as a dimension's, version 13). Defaults to 'mm'. Coordinates stay in mm whatever this is."),
      })
      .describe(
        "The dimensions an elevation or a section draws by itself, worked out from the plan each time: one of what it holds (its parent must be an \"elevation\"), with no position of its own, drawn in the view's coordinates under its floor and beside what it measures. Remove it for none; one is put in each view the tool makes.",
      ),
    z
      .object({
        ...base,
        type: z.literal('link'),
        from: Id.describe('The id of the object it starts from: for a control link, what controls (a switch, a dimmer, a push button).'),
        to: Id.describe('The id of the object it goes to: for a control link, what is controlled (a light, a socket).'),
        fromPort: z.string().optional().describe('Which connection of "from" it starts from, by its key among the ports its kind declares: "out2" for the second button of a double switch. Left out, the first port of its kind that fits.'),
        toPort: z.string().optional().describe('Which connection of "to" it goes to, by its key. Left out, the first port of its kind that fits.'),
        role: z.enum(LINK_ROLES).optional().describe("'control' (the default): \"from\" controls \"to\", whatever carries the order (a wire, a radio, a bus): drawn as a dashed curve, as on an electrical plan. 'run': a cable or a pipe goes from one to the other, drawn as a plain line; nothing is worked out from it yet."),
        bend: z.number().optional().describe('How much a control link bows, as a fraction of its length: 0 is straight, positive bows to the left of the way from "from" to "to" as seen on screen, negative to the right. Left out, 0.25 towards the middle of the page, so that a link between two things on a wall bows into the room.'),
      })
      .describe(
        'Joins two objects of the same page: a switch and a light it controls, a dimmer and its spotlights, a push button and a switched socket. It has no position of its own: it is drawn between the two objects, from the edge of one to the edge of the other, and follows them when they move. Removing either object removes the link. Version 4.',
      ),
    z
      .object({
        ...base,
        type: z.literal('divider'),
        a: Vec2Schema,
        b: Vec2Schema,
        through: z
          .array(Vec2Schema)
          .optional()
          .describe('Makes the divider a curve: the points, in order from a to b, that it flows through between its ends, as a curved line does. Absent or empty is a straight divider.'),
      })
      .describe('A line that separates two rooms where there is no wall, for example between a kitchen and a living room in one open space. It bounds rooms as a wall does and takes no space.'),
    z
      .object({
        ...base,
        type: z.literal('slab'),
        points: z.array(Vec2Schema).min(3).max(5000).describe('Its outline on the plan, closed (the last point is not repeated).'),
        thickness: z.number().positive().max(1e5).optional().describe('How thick it is, in mm (200 for 20 cm). Left out, the "slab" of its level when it has one, else 200.'),
        height: z
          .number()
          .min(-1e5)
          .max(1e5)
          .optional()
          .describe("How high its top is over the floor of its plan (its level's floor), in mm; 0 when left out, the slab then lying under the floor, as thick as it is. Negative lowers it, positive raises it (a platform, a mezzanine)."),
        material: Id.optional().describe("The id of the material it is made of, among the drawing's \"materials\", as for a wall. Left out, it is not specified."),
        hole: z
          .literal(true)
          .optional()
          .describe(
            'Makes it a floor opening rather than a slab: its outline is a hole in the floor of its plan (a stairwell, a double-height space), cut out of its level\'s own floor, of every slab drawn on its plan and of the ceilings of the level under it, and left out of the floor area of the rooms it lies in. Drawn on the plan as its outline, with what "inside" says in it. "thickness", "height" and "material" mean nothing on one. A stair cuts its own opening: draw one only where the hole must be larger than the stair.',
          ),
        inside: z
          .enum(['below', 'cross', 'both'])
          .optional()
          .describe(
            "What a floor opening (\"hole\") shows inside its outline on the plan, printed too: 'below', what stands on the level under it seen through it, faded (its walls, stairs, doors, windows and objects; a stairwell); 'cross', its outline crossed corner to corner, as a void is drawn; 'both', the cross over what is below. Left out, 'below'.",
          ),
      })
      .describe(
        "A slab: a floor or a roof plate of the building, an outline on the plan as thick as it says, its top \"height\" over the floor of its plan. Drawn on the plan as its outline alone, thin, so that the floors of rooms and the walls over it show as they are; cut in sections and seen in elevations as a band at its height, and raised in 3D. A level with a \"slab\" makes its floor by itself, under its walls and the spaces they close: draw a slab only for what differs (a terrace or a balcony past the walls, a floor of another thickness or material, a platform), which takes the place of the level's own floor where it lies.",
      ),
    z
      .object({
        ...base,
        type: z.literal('mosaic'),
        x: z.number(),
        y: z.number(),
        width: z.number().positive(),
        height: z.number().positive(),
        columns: z.number().int().min(1).max(MOSAIC_MAX_COLUMNS).optional().describe('How many columns its cells are laid in. Defaults to 3.'),
        rows: z.number().int().min(1).max(MOSAIC_MAX_ROWS).optional().describe('How many rows its grid has at least, empty places showing where more can go; more come when what it holds needs them. Defaults to 1.'),
        gap: z.number().nonnegative().optional().describe('The space between two cells, in mm. Defaults to 0.'),
        padding: z.number().nonnegative().optional().describe('The space between its edge and its cells, in mm. Defaults to 0.'),
      })
      .describe(
        "A board of pictures and views, its top-left corner at (x, y), upright: what it holds (its children: \"image\", \"camera\", \"elevation\" and \"planview\" nodes, nothing else) is laid out in cells, in their order, on a grid of \"columns\" columns and \"rows\" rows, more rows when they need them, the rows sharing its height. Each piece covers as many columns and rows as its \"cell\" says, put in the first place it fits, reading across from the top left. Where each piece is drawn (an image's box and \"crop\", a viewpoint's \"frame\", an elevation's or a plan view's x, y and \"scale\") is worked out from its cell whenever the mosaic or what it holds changes: set its cell, not those.",
      ),
    z
      .object({
        ...base,
        type: z.literal('paper'),
        x: z.number(),
        y: z.number(),
        width: z.number().nonnegative(),
        height: z.number().nonnegative(),
        scale: z.number().positive().optional().describe('The drawing scale of the sheet, as the N of 1:N. Default 100. An A3 sheet (420 × 297 mm of paper) at 1:100 is 42000 × 29700 here.'),
        plain: z.boolean().optional().describe('When true, this sheet leaves out what the drawing puts on every sheet (the component that has a "sheet" size).'),
        titleBlock: z
          .object({
            project: z.string().optional().describe('Overrides the project of the drawing on this sheet.'),
            author: z.string().optional().describe('Overrides the author of the drawing on this sheet.'),
            date: z.string().optional(),
            number: z.string().optional(),
            revisions: z.string().optional().describe("The sheet's revisions, one per line, each its mark, date and description separated by '|' (\"2 | 2026-11-17 | Issued for permit\"). Only the strip shows them (the drawing's \"settings\", titleBlock)."),
            hide: z.array(z.string()).optional().describe("Entries this sheet leaves out, among project, client, address, sheet, page, author, scale, format, date, number and revisions. Defaults to ['page']."),
          })
          .optional()
          .describe(
            'When present (even empty), the sheet gets a border and a title block, in its bottom right corner or down its right edge, as the drawing\'s "settings" say (titleBlock). The block is made of the entries that have something to say and are not hidden: the project, client and address (from the document\'s "info"; the project falls back on the document name), the name of the paper and of its page, the author, the scale and format, and the date, sheet number and revisions given here. An entry with nothing in it takes no room. Texts may hold fields such as {date} or {page-number}.',
          ),
      })
      .describe(
        'A sheet of paper laid on the drawing, with its top-left corner at (x, y): it frames the part of the drawing meant for one printed sheet. Width and height are in drawing millimetres like everything else. It has no children: whatever lies entirely inside its rectangle is on it, and is moved and copied with it in the editor.',
      ),
    z.object({
      ...base,
      type: z.literal('ellipse'),
      counted,
      cx: z.number(),
      cy: z.number(),
      rx: z.number().nonnegative(),
      ry: z.number().nonnegative(),
      rotation,
      from: z.number().optional().describe('With `to`, makes it an arc: the angle in degrees where the arc starts, measured clockwise on screen from the X axis.'),
      to: z.number().optional().describe('The angle where the arc ends, going clockwise from `from`.'),
    }),
    z
      .object({
        ...base,
        type: z.literal('text'),
        x: z.number(),
        y: z.number(),
        text: z.string(),
        size: z.number().positive(),
        rotation,
        font,
        bold: z.boolean().optional(),
        align: z.enum(['left', 'center', 'right']).optional().describe("Which part of each line is at x: its left end (the default), its middle, or its right end."),
        spans: z
          .array(
            z.object({
              from: z.number().int().nonnegative(),
              to: z.number().int().nonnegative(),
              bold: z.boolean().optional(),
              italic: z.boolean().optional(),
              underline: z.boolean().optional(),
              strike: z.boolean().optional(),
              scale: z.number().positive().optional().describe('Times the size of the text.'),
              color: z.string().optional().describe("A colour, as the style's stroke is written."),
            }),
          )
          .optional()
          .describe(
            'Parts of the text set apart (rich text): each covers the characters of `text` from `from` to `to` (excluded, counted as JavaScript counts a string) and says only what it changes. When the words change, give the spans again.',
          ),
      })
      .describe(
        'Text anchored at the left end of the baseline of its first line; a line break in the text starts a new line below. Size is the font size in mm. These fields are filled in when it is drawn: {date}, {page} (name of the page it is on), {page-number}, {pages} (how many pages there are), {document}.',
      ),
    z
      .object({
        ...base,
        type: z.literal('annotation'),
        a: Vec2Schema.describe('The tip: the point the note is about.'),
        b: Vec2Schema.describe('Where the leader ends and the text sits. The text runs away from the tip: to the right of b when b is right of a, otherwise ending at b.'),
        text: z.string().describe('The note. May be empty, which leaves an arrow.'),
        size: z.number().positive().optional().describe('Text size in mm. Defaults to 200.'),
        font,
        startMarker: tip.describe("Symbol at the tip (a). Defaults to 'arrow'."),
        endMarker: tip.describe("Symbol at the text end (b). Defaults to 'none'."),
        markerSize: z.number().positive().optional().describe('Length of the end symbols in mm. Defaults to three quarters of the text size.'),
        shape: z.enum(LEADER_SHAPES).optional().describe("The path of the leader: 'curve' (the default, see bend), 'straight', or 'elbow', which leaves the text level and then turns square to reach the tip."),
        bend: z.number().optional().describe('How much a curved leader bows, as a fraction of its length: 0 is straight, positive bows one way and negative the other. Defaults to 0.2.'),
      })
      .describe('A note pointing at something: a leader line from the tip a to the point b, with text beside b.'),
    z
      .object({
        ...base,
        type: z.literal('gridline'),
        a: Vec2Schema,
        b: Vec2Schema,
        label: z.string().describe('What its bubble says, as "A" or "1".'),
        bubbles: z.enum(GRIDLINE_BUBBLES).optional().describe("Which ends carry the bubble: 'start' (at a, the default), 'end' (at b), 'both' or 'none'."),
        size: z.number().positive().optional().describe('The diameter of the bubble in mm. Defaults to 800; the label is half as tall.'),
        font,
      })
      .describe(
        'A grid line: a line of the building\'s grid from a to b, with a circle (its bubble) past one end or both, the label written upright inside; a label too wide for the circle stretches it level into a pill. Its "style" is the line, usually dashed; the bubble and the label take its colour and weight but are never dashed.',
      ),
    z
      .object({
        ...base,
        type: z.literal('wall'),
        a: Vec2Schema,
        b: Vec2Schema,
        thickness: z.number().positive().describe('In mm.'),
        material: Id.optional().describe(
          'The id of the material it is made of, among the drawing\'s "materials": it is drawn in its colour and pattern unless its style gives its own, and counted under it. Left out, it is of the default material. Walls of one material that meet are drawn as one; between walls of different materials that touch, a line is drawn. A wall built of several materials (brick lined with insulation, then plaster) is several walls side by side, each of one.',
        ),
        justify: z
          .enum(['left', 'center', 'right'])
          .optional()
          .describe(
            'Which line of the wall a and b are: absent or "center", its middle; "left" or "right", that face, as the wall runs from a to b, the whole thickness then lying on the other side. Corners are where these lines meet, so walls drawn by the same face keep that face flush whatever their thicknesses, and a change of thickness grows away from the line.',
          ),
        bulge: z
          .number()
          .optional()
          .describe(
            'Makes the wall curved: how far, in mm, the middle of its line (see "justify") stands off the straight line from a to b, the wall then following the arc of a circle through a, that point and b. Positive bows to the right of the direction a to b as seen on screen, negative to the left. At most half the distance from a to b, which is a half circle. Absent or 0 is a straight wall.',
          ),
        height: z.number().positive().optional().describe('How high it stands, in mm, when that differs from its page (on a level, its "height", up to the underside of the slab above). Used to measure its face; nothing is drawn with it.'),
        railing: z
          .literal(true)
          .optional()
          .describe(
            'Makes it a railing (a solid balustrade) rather than a wall: drawn as a wall is, of a material as a wall is, and joined at corners to the railings it meets as walls are to walls, but never joined to a wall nor merged into one: an end on a wall stops flat against its face. It bounds no room (rooms do not close against it), takes no door or window, is left out of room floors and of the schedules of walls, and is named a railing in the Structure list. Drawn with the Railing tool, which sets it.',
          ),
        railingStyle: z
          .enum(['solid', 'glass', 'posts'])
          .optional()
          .describe(
            'How a railing is made, where it is one: a solid balustrade of its material ("solid", and what is left out), a balustrade of glass ("glass"): on the plan a glass panel tinted and outlined, with the handrail along its line, in an elevation a glass panel between posts, with the handrail on top, in 3D the glass panel (seen through), its handrail and posts, of metal; or a railing of upright bars ("posts"): a handrail over a lower rail on posts, with upright bars between them, drawn as metal (lines on the plan, a frame with bars in elevations, a handrail and rails on posts with the bars in 3D). Placed and joined as a solid railing is.',
          ),
        edges: z
          .object({ left: WallEdgeSchema.optional(), right: WallEdgeSchema.optional(), a: WallEdgeSchema.optional(), b: WallEdgeSchema.optional() })
          .optional()
          .describe(
            'The lines of its outline one by one, each with a look of its own over the wall\'s style. "left" and "right" are its two faces, as it runs from a to b; "a" and "b" are the lines across its ends. "show": false hides a line. Across an end, left out, the line is drawn when the end is free or stops against another wall, and not where two walls are joined into one; "show": true draws the line between two joined walls (what cutting a wall in two gives).',
          ),
        joins: z
          .object({ a: join, b: join })
          .optional()
          .describe(
            "How each end is finished where it meets exactly one other wall. Left out (the default), the corner is automatic: a sharp point, cut off when the walls meet at less than 60° and the point would stick out. 'miter' keeps the sharp point at any angle, 'round' and 'bevel' round or cut that corner off, and 'through' with 'butt' on the other wall's end lets this wall run past while the other stops against it. Give both ends of a corner the same value, or the through/butt pair. 'free' joins this end to nothing, even where other walls end at the same point: it ends square, or cut along the side of a wall it stops against, and moving those walls leaves it where it is.",
          ),
      })
      .describe('A wall along the line a-b (its middle, or one of its faces with "justify"), straight or, with "bulge", an arc. Walls sharing an endpoint are drawn joined.'),
    z
      .object({
        ...base,
        type: z.literal('dimension'),
        a: Vec2Schema,
        b: Vec2Schema,
        offset: z.number().describe('Signed distance from the measured points to the dimension line.'),
        text: z.string().optional().describe('Replaces the measured value when set.'),
        dimensionStyle: Id.optional().describe('The id of the dimension style it is drawn in, among the document\'s "dimensionStyles". It takes what the style defines, except where it gives itself a value.'),
        ...dimensionLook,
      })
      .describe(
        'A linear dimension: an annotation showing the distance between a and b. The node "style" styles the dimension line and its end markers.',
      ),
    z
      .object({
        ...base,
        type: z.literal('radialDimension'),
        centre: Vec2Schema.describe('The centre of the arc or circle measured.'),
        at: Vec2Schema.describe('The point of the arc or circle the leader starts from: its radius is how far it is from the centre.'),
        leader: z.number().optional().describe('How far the leader runs on from the arc, away from the centre, to the text, in mm; negative, it runs in towards the centre. Defaults to twice the text size.'),
        text: z.string().optional().describe('Replaces the measured value when set.'),
        dimensionStyle: Id.optional().describe('The id of the dimension style it is drawn in, as for a dimension.'),
        ...dimensionLook,
      })
      .describe(
        'A radius dimension: an arrow on an arc or a circle at "at", its leader running on from there to the text, which writes R and the radius (the distance from "centre" to "at"). "startMarker" is the symbol on the arc (an arrow when left out). The node "style" styles the leader.',
      ),
    z
      .object({
        ...base,
        type: z.literal('angleDimension'),
        centre: Vec2Schema.describe('Where the two lines measured meet, or would.'),
        a: Vec2Schema.describe('A point along the first line, which the angle is measured from.'),
        b: Vec2Schema.describe('A point along the second line, which the angle is measured to.'),
        radius: z.number().positive().describe('How far from the centre its arc is drawn, in mm.'),
        text: z.string().optional().describe('Replaces the measured value when set.'),
        dimensionStyle: Id.optional().describe('The id of the dimension style it is drawn in, as for a dimension.'),
        ...dimensionLook,
      })
      .describe(
        'An angle dimension: an arc round "centre", "radius" away, from the line through "a" clockwise on screen (Y down) to the line through "b", with the angle written in degrees ("decimals" places, 0 by default) beside its middle. Where the arc lies past "a" or "b", an extension line runs out to it along that line. Its end symbols are arrows when left out.',
      ),
    z
      .object({
        ...base,
        type: z.literal('construction'),
        a: Vec2Schema,
        b: Vec2Schema,
      })
      .describe('A construction line: an endless guide through a and b to draw against, shown and snapped to in the editor only, never printed nor exported. Its "style" is its look; it is dashed unless it says otherwise.'),
    z
      .object({
        ...base,
        type: z.literal('image'),
        asset: Id.describe('Id of the asset holding the picture.'),
        x: z.number(),
        y: z.number(),
        width: z.number().positive().describe('Width the picture covers, in mm. Together with height this sets its scale.'),
        height: z.number().positive(),
        rotation,
        opacity: z.number().min(0).max(1).optional().describe('Defaults to 1.'),
        crop: z
          .object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), width: z.number().positive().max(1), height: z.number().positive().max(1) })
          .optional()
          .describe('The part of the picture shown, in fractions of its width and height from its top-left corner: {x: 0.25, y: 0, width: 0.5, height: 1} shows the middle half across. That part fills the box (x, y, width, height). Left out, all of it.'),
        cell,
      })
      .describe('A picture placed with its top-left corner at (x, y), typically a scanned plan to trace over, or one of the pictures of a mosaic.'),
    z
      .object({
        ...base,
        type: z.literal('instance'),
        component: Id.describe('Id of the component node being placed.'),
        x: z.number(),
        y: z.number(),
        rotation,
        flipX: z.boolean().optional(),
        scale: z.number().positive().optional().describe('Size multiplier of this placement. Defaults to 1.'),
        scaleX: z.number().positive().optional().describe('Stretch of this placement along the component\'s own X axis, on top of "scale": wider than it is drawn. Defaults to 1.'),
        scaleY: z.number().positive().optional().describe('Stretch of this placement along the component\'s own Y axis, on top of "scale": taller than it is drawn. Defaults to 1.'),
        z: z.number().nonnegative().optional().describe('How high above the floor its underside is, in mm, as elevations draw it: a mirror, a shelf. Left out, it stands on the floor.'),
        of: Id.optional().describe(
          "Makes it a tag: the id of the object it is the tag of (a door, a window), on the same page or in the same component. The texts of its component write that object's {name} (a door's or a window's name is its mark, as 'D01'), {width}, {height} and {sill} (metres, or feet and inches) where they say so. It follows the object when the object moves, and goes when it is removed. Version 11.",
        ),
        leader: z.boolean().optional().describe('For a tag: an arrow is drawn from the edge of the tag to the object it is the tag of, a door\'s or a window\'s middle. Defaults to false.'),
        leaderPath: z.enum(LEADER_SHAPES).optional().describe("For a tag's arrow: its path, 'straight' (the default), 'curve' (see leaderBend) or 'elbow', level from the tag and then square to the object."),
        leaderBend: z.number().optional().describe("For a tag's curved arrow: how much it bows, as a fraction of its length, one way or the other. Defaults to 0.2."),
        leaderEnd: tip.describe("For a tag's arrow: the symbol at the object. Defaults to 'arrow'."),
        leaderSize: z.number().positive().optional().describe("For a tag's arrow: how long that symbol is, in mm. Defaults to 120."),
        unit: z.enum(['mm', 'cm', 'm', 'in', 'ft', 'ft-in']).optional().describe("For a tag: the unit {width}, {height} and {sill} are written in. Defaults to 'm', or 'ft-in' in an imperial drawing."),
        decimals: z.number().int().min(0).max(6).optional().describe('For a tag: decimal places of the sizes it writes. Defaults to 0 for mm, 1 for cm and in, 2 for m and ft.'),
        showUnit: z.boolean().optional().describe("For a tag: its unit is written after each size it writes, as '0.90 m'. Feet and inches always say theirs. Defaults to false."),
        language: z.string().optional().describe('For a tag: the language code it names an object of no name of its own in, by its kind (as "fr": "Porte"), as the person who made it reads. Left out, in English.'),
      })
      .describe('A placement of a component. Editing the component updates every instance.'),
    z
      .object({
        ...base,
        type: z.literal('parametric'),
        kind: z.string().describe("Parametric kind registered by an extension, e.g. 'arch.stair'."),
        props: z.record(z.string(), z.unknown()).describe('Parameters of the kind. Missing ones use the kind defaults.'),
        x: z.number(),
        y: z.number(),
        rotation,
        flipX: z.boolean().optional(),
        z: z
          .number()
          .nonnegative()
          .optional()
          .describe("How high above the floor it is, in mm: for an object fixed on a wall, to its centre (a socket's or a switch's height) unless its kind measures it to its underside; for anything else, to its underside (a raised unit, a shelf). Left out, its kind's usual height for an object fixed on a wall, else on the floor. The plan writes it only with showHeight."),
        showHeight: z.boolean().optional().describe('For an object fixed on a wall: its height above the floor is written beside it on the plan, as electrical plans do.'),
        material: Id.optional().describe(
          'For an object made of a material as a wall is (a column): the id of that material, among the drawing\'s "materials". Its plan is drawn in its colour and pattern, as one with the walls of that material it touches. Left out, it is not specified, drawn white as such walls are. Other kinds ignore it.',
        ),
        networks: z
          .array(Id)
          .max(MAX_NETWORKS_OF_NODE)
          .optional()
          .describe('The networks it is on, among the drawing\'s "networks": for a socket, a light or an appliance, the electrical circuit that feeds it (one). An id the drawing does not have is ignored.'),
        showCircuit: z.boolean().optional().describe('The number of the electrical circuit it is on ("C3") is written beside it on the plan, as electrical plans do.'),
      })
      .describe('An object generated from parameters by an extension. Unknown kinds are preserved and drawn as a placeholder.'),
  ])
  .describe('All coordinates and lengths are millimetres. X grows to the right, Y grows downward.')

/** How a whole drawing writes its numbers, and lays out the title blocks of its sheets. What is placed in it follows, unless it says otherwise itself. */
export const DrawingSettingsSchema = z.object({
  system: z.enum(['metric', 'imperial']).optional().describe("'imperial': areas in square feet, and the lengths, volumes and thicknesses of tables of quantities in feet and inches. Defaults to 'metric' (square metres, metres)."),
  decimal: z.enum(['.', ',']).optional().describe("The decimal separator of the areas, tables and dimensions. Defaults to '.'."),
  site: z
    .object({
      latitude: z.number().min(-90).max(90).describe('In degrees, north positive: 48.857 for Paris.'),
      longitude: z.number().min(-180).max(180).describe('In degrees, east positive: 2.352 for Paris, -74.006 for New York.'),
      timeZone: z.string().optional().describe("The time zone of its clocks, as IANA names them ('Europe/Paris'), with its summer time. Left out, the hour of the longitude."),
    })
    .optional()
    .describe('Where the building stands, for where the sun is ("sun"). Left out, a sun takes Paris.'),
  titleBlock: z
    .object({
      layout: z
        .enum(['corner', 'strip'])
        .optional()
        .describe("'corner' (the default): a block of values in the bottom right corner. 'strip': a column down the right edge of the sheet, as US sheets have it, each entry under its caption, the project at the top, the revisions under it and the sheet title and number at the bottom."),
      labels: z.record(z.string(), z.string()).optional().describe('The captions of the strip, by entry (project, client, address, sheet, page, author, scale, format, date, number, revisions). Left out, English ones; an empty one is not drawn.'),
    })
    .optional()
    .describe('How the title blocks of every sheet are laid out, the same throughout the set. Left out, in the corner. What each sheet shows is its own ("titleBlock" of a paper).'),
  grid: z
    .object({
      spacing: z.number().positive().describe('How far apart the main lines of the grid are, in mm: 910 for the Japanese module.'),
      divisions: z.number().int().min(1).max(GRID_DIVISIONS).optional().describe('Into how many parts the finer lines divide each square of the main ones: 2 gives lines every 455 mm between those every 910 mm. Defaults to 1, no finer lines.'),
    })
    .optional()
    .describe('The grid the editor shows and snaps to, from the origin. Left out, the grid changes with the zoom (1, 5, 10, 50, 100 mm…), every tenth line darker. It is never printed or exported.'),
})

/**
 * A network of the drawing (`networks`), defined once as a material is, and named by the objects on
 * it (their `networks`): for now an electrical circuit of the consumer unit, or the residual current
 * device a group of circuits hangs from. Its `domain` is an open word, so that water, drainage or
 * heating take their own later with the same map.
 */
export const NetworkSchema = z
  .object({
    id: Id,
    domain: z.string().describe("What it carries: 'electrical'. Other words are kept and ignored."),
    kind: z.string().optional().describe("In the 'electrical' domain: 'circuit' (the default), a circuit of the consumer unit with its breaker, or 'rcd', a residual current device the circuits under it name as their \"parent\"."),
    name: z.string().optional().describe('What it feeds, in a few words ("Living room sockets"). Circuits are numbered C1, C2… in the order of the map, RCDs 1, 2…; left out, a circuit is called by its use.'),
    parent: Id.optional().describe("For a circuit: the id of the RCD it is under. Left out, it is under none, which NF C 15-100 does not allow."),
    use: z
      .string()
      .optional()
      .describe(
        "For a circuit, what it feeds, which gives its usual breaker and cable and the rules it is checked by: 'lighting', 'sockets', 'kitchen' (the kitchen's sockets), 'cooking' (a hob or cooker), 'oven', 'dishwasher', 'washer', 'dryer', 'freezer', 'waterheater', 'heating', 'shutters', 'ventilation', 'ev' (charging a car), 'other'. Defaults to 'other'.",
      ),
    rating: z.number().positive().max(1000).optional().describe("Its rating, in amperes: a circuit's breaker (16, 20, 32), an RCD's (25, 40, 63). Left out, the usual one for its use (a circuit) or 40 (an RCD)."),
    cable: z.number().positive().max(1000).optional().describe("For a circuit: the cross-section of its conductors, in mm² (1.5, 2.5, 6). Left out, the usual one for its use."),
    power: z.number().nonnegative().max(1e7).optional().describe('For a circuit: the power it draws, in watts, for the power balance. Left out, estimated from what is on it and its use.'),
    type: z.string().optional().describe("For an RCD: its type, 'AC', 'A' (the default), 'F' or 'B'."),
    sensitivity: z.number().positive().max(10000).optional().describe('For an RCD: its sensitivity, in mA. Defaults to 30.'),
  })
  .describe('A network of the drawing: an electrical circuit, or an RCD over circuits.')

/**
 * Settings saved under a name for a tool to draw with, picked before drawing: a wall's thickness,
 * material and layer, or the parameters of a door or a window. Nothing drawn stays linked to them:
 * picking one only sets the tool, as typing its values would.
 */
export const PresetSchema = z
  .object({
    id: Id,
    name: z.string(),
    of: z.string().describe("What they are for: 'wall', or the kind of a parametric object ('arch.door', 'arch.window')."),
    thickness: z.number().positive().optional().describe('For a wall: its thickness, in mm.'),
    material: Id.optional().describe("For a wall: its material, among the drawing's \"materials\". Left out, the default one."),
    layer: Id.optional().describe('The layer what is drawn goes on, among the drawing\'s "layers". Left out, the layer in use.'),
    props: z.record(z.string(), z.unknown()).optional().describe('For a parametric object: its parameters, as its "props". Those left out take their defaults.'),
  })
  .describe('Settings a tool draws with, saved under a name.')

export const DocumentSchema = z
  .object({
    format: z.literal(FORMAT),
    version: z.literal(FORMAT_VERSION),
    id: Id,
    name: z.string(),
    unit: z.literal('mm'),
    layers: z.record(Id, LayerSchema).describe('Layers by id.'),
    colors: z.record(Id, SharedColorSchema).optional().describe('Shared colours by id, referred to from colour properties as "var(--<id>)".'),
    materials: z.record(Id, MaterialSchema).optional().describe('Materials by id, referred to from walls and the floors of rooms by "material".'),
    dimensionStyles: z.record(Id, DimensionStyleSchema).optional().describe('Dimension styles by id, referred to from dimensions by "dimensionStyle".'),
    networks: z.record(Id, NetworkSchema).optional().describe('The networks of the drawing by id: the circuits of its consumer unit and the RCDs over them, named by the objects on them ("networks" of a parametric object). Kept in the order they are numbered in.'),
    presets: z.record(Id, PresetSchema).optional().describe('Settings saved under a name for the editor\'s tools (walls, doors, windows), by id. Nothing in the drawing refers to them.'),
    assets: z.record(Id, AssetSchema).optional().describe('Embedded files by id. Large; tools that only need the drawing can ignore it.'),
    nodes: z
      .record(Id, NodeSchema)
      .describe('Every node by id, as a flat map. The tree is expressed by each node\'s "parent" and "order".'),
    info: z
      .object({ project: z.string().optional(), client: z.string().optional(), address: z.string().optional(), author: z.string().optional() })
      .optional()
      .describe('What the drawing says about itself, shown in the title block of every sheet: the project (the document name when not given), the client, the address of the site (lines separated by a line break), the author.'),
    settings: DrawingSettingsSchema.optional().describe('How the drawing writes its numbers (the floor areas of its rooms, its tables of quantities, its dimensions) and lays out the title blocks of its sheets. Left out, in metric with a decimal point, the block in the corner.'),
    meta: z.record(z.string(), z.unknown()).optional(),
  })
  .describe('An OpenCalque document (.opencalque file).')

/** Every type of node this version of the format knows. */
export const NODE_TYPES: string[] = NodeSchema.options.map((option) => option.shape.type.value)

export type Style = z.infer<typeof StyleSchema>
export type Layer = z.infer<typeof LayerSchema>
export type Asset = z.infer<typeof AssetSchema>
export type Node = z.infer<typeof NodeSchema>
export type NodeType = Node['type']
export type NodeOf<T extends NodeType> = Extract<Node, { type: T }>
export type ContainerNode = NodeOf<'page'> | NodeOf<'component'>
/** What a plan is worked out in: a page, a component, or a level of a page (`rootOf`). */
export type PlanRoot = ContainerNode | NodeOf<'level'>
export type Document = z.infer<typeof DocumentSchema>
export type DrawingSettings = z.infer<typeof DrawingSettingsSchema>
export type Preset = z.infer<typeof PresetSchema>
export type Network = z.infer<typeof NetworkSchema>
