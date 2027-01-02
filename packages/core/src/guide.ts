import { nodeJsonSchema } from './jsonschema'
import { MOST_ROWS, type ParamDef, type ParametricKind, type Registry } from './registry'

/*
 * How drawings are stored and edited, written for a model. It is the part of what the assistant is
 * told that holds for anyone editing a drawing with the tools of tools.ts, so the assistant's prompt
 * takes it whole, the MCP server gives it to outside agents, and `opencalque guide` prints it.
 */

const CHECKING = `# Checking your work

The result of apply_operations lists under "problems" what the edit got wrong that the drawing can tell: a room whose walls do not close and the wall end that may be why, walls drawn over each other, a door or window outside its wall, a stair through a wall or over an opening. Put right those you caused. check_drawing lists every such problem of a page, those that were there before you included.

A room's area is not stored: it comes from the walls each time. Use measure_drawing for floor areas, wall lengths and counts rather than working them out, and to confirm what you report.`

/** A parameter as the guide says it: its type or its options, its unit, its default; a list, the fields of its rows. */
function paramSaid(p: ParamDef): string {
  if (p.type === 'list') return `list of up to ${p.most ?? MOST_ROWS} {${(p.items ?? []).map((item) => `${item.key}: ${paramSaid(item)}`).join(', ')}}`
  return `${p.options ? `one of ${p.options.join(' | ')}` : p.type}${p.unit === 'length' ? ' in mm' : p.unit === 'angle' ? ' in degrees' : ''} (default ${p.default})${p.said ? `: ${p.said}` : ''}`
}

/** The same in few characters, for the list of every kind: a default with its unit says its type. A text and a list are said in full. */
function paramShort(p: ParamDef): string {
  if (p.type === 'list' || (p.type === 'string' && !p.options)) return paramSaid(p)
  return `${p.default}${p.unit === 'length' ? ' mm' : p.unit === 'angle' ? '°' : ''}${p.options ? `, of ${p.options.join(' | ')}` : ''}${p.said ? `: ${p.said}` : ''}`
}

/** The ports a kind has with its defaults, as the guide lists them; none when it has none. */
function portsOfKind(kind: ParametricKind) {
  if (!kind.ports) return undefined
  try {
    const defaults = Object.fromEntries(kind.params.map((p) => [p.key, p.default]))
    const ports = kind.ports(defaults).map(({ key, carries, way, required }) => ({ key, carries, way, ...(required ? { required } : {}) }))
    return ports.length > 0 ? ports : undefined
  } catch {
    return undefined
  }
}

const LOOKING = `Use view_drawing to look at what you drew after anything more than a small edit: rooms that close can still be the wrong shape, and furniture can stand in a doorway.`

/** The JSON Schema of each type of node, by type. */
function schemasByType(): Map<string, unknown> {
  const { oneOf } = nodeJsonSchema() as unknown as { oneOf: { properties: { type: { const: string } } }[] }
  return new Map(oneOf.map((schema) => [schema.properties.type.const, schema]))
}

/** The types of node there are. */
export const nodeTypes = (): string[] => [...schemasByType().keys()]

/** The JSON Schema of one type of node, or undefined when there is no such type. */
export const nodeTypeSchema = (type: string): unknown => schemasByType().get(type)

/**
 * What anyone editing a drawing with the tools needs to know: the format, what is not obvious from
 * it, the operations, and how to check the result. `pictures` says whether the reader can be shown
 * pictures, and so use view_drawing. The schema of every node is seven parts in eight of it, which
 * a client would keep out of the conversation as too large, so with `schema` false the types are only
 * named, for the reader to ask for those it uses (`nodeTypeSchema`).
 */
export function drawingGuide(registry: Registry, { pictures = true, schema = true }: { pictures?: boolean; schema?: boolean } = {}): string {
  const kinds = [...registry.parametric.values()].map((k) => ({
    kind: k.kind,
    what: k.description ? `${k.label}. ${k.description}` : k.label,
    props: Object.fromEntries(k.params.map((p) => [p.key, paramShort(p)])),
    // Ready configurations of it, each the props it is placed with: a sink is a base unit with these.
    models: k.models ? Object.fromEntries(k.models.map((model) => [model.label, model.props])) : undefined,
    // Only what is not the usual, so that sixty kinds stay well within what a client takes from a tool.
    cutsWalls: k.opening ? true : undefined,
    fixedOnWall: k.mount?.on === 'wall' ? { back: k.mount.back || undefined, out: k.mount.out === 'up' ? 'up' : undefined, height: k.mount.height } : undefined,
    againstWall: k.mount?.on === 'floor' ? { back: k.mount.back || undefined, out: k.mount.out === 'up' ? 'up' : undefined } : undefined,
    ports: portsOfKind(k),
  }))
  return `# How a drawing is stored

A drawing is a flat map of nodes, plus its layers, shared colours, materials and dimension styles. Each node has an "id", a "type", a "parent" and an "order". Pages and components are the roots: their parent is null. Every other node sits in a page, in a component, or in a group, which may itself be in a group, to any depth. "order" sets the stacking among siblings; it is a fractional-indexing key such as "a0" or "a1V". Leave it out when adding a node, which puts the node on top; never invent one such as "top" or "1". Nodes may also carry "name", "layer" (a layer id), "visible", "locked", "style" (stroke, strokeWidth, fill, dash, pattern), "modifiers" and "meta".

All coordinates and lengths are millimetres. X grows to the right and Y grows downward, as on a screen, so a point further down the sheet has a larger Y. Rotations are in degrees, clockwise. A line weight (strokeWidth) is in screen pixels; one pixel prints as 0.25 mm.

${
    schema
      ? `This is the JSON Schema of a node, which lists every type and its properties:

${JSON.stringify(nodeJsonSchema())}`
      : `The types of node are ${nodeTypes().join(', ')}. Before you first use a type, get the JSON Schema that lists its properties: call read_guide with its "type" (on the command line, opencalque guide --type <type>).`
  }

# Things that are not obvious from the schema

Walls are defined by a line from "a" to "b" plus a thickness. The line is the wall's middle, or with "justify": "left" or "right" that face of it (as it runs from a to b), the whole thickness then lying on the other side: draw outside walls by their inner face so that rooms keep their size and walls of different thicknesses stay flush inside. Two walls join cleanly only when their ends are exactly the same point, so reuse the same coordinates for a shared corner. A typical interior wall is 100 mm thick and an exterior one 200 to 300 mm. "bulge" bends a wall into an arc. "joins" chooses how an end meets one other wall: "round" or "bevel" on both ends of the corner, or "through" on the wall that runs past and "butt" on the one that stops against it; without it the corner is mitred. "free" on an end joins it to no wall, even where other walls end at the same point.

A dimension style (the document's "dimensionStyles", managed with add_dimension_style, update_dimension_style and remove_dimension_style) defines whichever properties of a dimension it gives a value to; dimensions take it with "dimensionStyle": "<id>" and may still give a value of their own.

A material (the document's "materials", managed with add_material, update_material and remove_material) is what something is built of: a name, and the "fill" and "pattern" it is drawn with. A wall is of one material, with "material": "<id>", and drawn in its colour and pattern; walls of one material that meet are drawn as one, and a line is drawn between walls of different materials that touch. A wall built of several materials (brick, an insulation lining, plaster) is several walls side by side, each of one material and its own thickness, laid face to face: draw them with "justify" on the face they share so that they stay flush. A door or window set in one of them goes through those laid against it. A wall or a floor of no material is not specified yet (a white wall, a tinted floor). A room's floor may be of a material too, with "material": "<id>", for its colour and to be counted under it.

A "table" node shows quantities measured on a page, kept up to date: put it at "x", "y" with a "schedule" ("objects", "floors", "rooms", "walls", "materials" or "openings") and a "title". It counts the page it is on unless "source" names another page.

A "parametric" node is an object drawn from parameters. These kinds are available, each of its "props" described by its default: "900 mm" is the number 900, in millimetres; "90°" the number 90, in degrees; "2" a number; "false" a boolean; "Left, of Left | Right" one of the values listed. Give numbers as numbers, without the unit:

${JSON.stringify(kinds)}

Kinds with "cutsWalls" are doors and windows. One cuts an opening when it lies on a wall: put its insertion point (x, y) in the middle of the wall's thickness (on its line for a wall without "justify", half its thickness off it towards the wall otherwise) and set its rotation to the wall's direction, the angle from the wall's "a" to "b". The opening then runs along the wall from the insertion point for its width. It adapts to the wall's thickness by itself, and moves with the wall only by being on it.

Kinds with "fixedOnWall" (sockets, switches, wall lights) are fixed on a face of a wall, and follow the wall when it changes only while they are exactly on it. Their own point (0, back) lies on the face, "back" being 0 when not given, their own X along it, and they stand out of the wall into the room towards their own +Y, or -Y when "out" is "up". For a wall whose direction from "a" to "b" is the angle θ, that is rotation θ on its right face (the face to the right as it runs from a to b, at +90° from its direction since Y grows downward) and θ + 180 on its left face, adding 180 to either when "out" is "up"; then place the insertion point so that (0, back) turned by that rotation lands on the face. "z" on such an object is its height above the floor in mm, to its centre; left out, it is the "height" given. Kinds with "againstWall" (kitchen units, a fridge, a washbasin) stand on the floor with their back against a face, placed by the same rule. Anything else, and a placement of a component, stands on the floor too unless given "z", the height of its underside above the floor in mm (a raised unit, a shelf, a mirror), which elevations draw it at.

A "group" holds several nodes so they are selected, moved and stacked as one. It has no coordinates of its own: to group nodes, add a group and set their "parent" to its id; to move a group, move the nodes inside it. Its "opacity" (0 to 1, 1 when left out) makes everything inside it see-through.

A "component" is a reusable definition and an "instance" places it, with "x", "y", "rotation", "scale" and "flipX", and "scaleX" and "scaleY" to stretch it wider or taller than it is drawn. To repeat the same furniture or symbol several times, make one component and place instances of it; changing the component changes them all. An instance has no look of its own, and what a component holds has no layer: what the component draws without a colour takes the colour of the layer of each instance, so to show placed furniture grey (existing) or red (to demolish), put the instances on a layer of that colour. Giving an instance a "style", or a node inside a component a "layer", is refused.

A shared colour (the document's "colors", managed with add_color, update_color and remove_color) is used by setting a colour property, such as style.stroke, style.fill or a layer's color, to "var(--<id>)"; changing the shared colour then recolours everything that refers to it. A colour property may also be "var(--layer)": the colour of the layer the node is on, for a fill or a text that should follow its layer as a stroke with no colour of its own already does.

"modifiers" is a list of non-destructive changes to how a node is drawn, applied in order: {"type":"crop","frame":{"x":…,"y":…},"params":{"width":…,"height":…}} shows only what is inside that rectangle; {"type":"hatch","params":{"pattern":"Lines"|"Planks"|"Tiles","spacing":…,"angle":…}} gives a closed shape or a room a floor pattern; {"type":"repeat",…} draws copies in rows and columns. Setting "modifiers" replaces the whole list.

A "room" names the space enclosed by the walls around its point (x, y): add one with a "name" at a point inside closed walls, and its floor and area are worked out from the walls each time it is drawn. A "divider" (a to b) splits an open space into two rooms where there is no wall; its ends must lie on walls.

A "link" joins two objects of the same page by their ids, "from" and "to", through the "ports" their kinds list: a control link (the default "role") says that "from" controls "to", a switch and the light it turns on, a dimmer and its spotlights, a push button and a switched socket, whatever carries the order (a wire, a radio, a bus). It goes from a port that gives control ("way": "out") to one that takes it ("in"); "fromPort" names which, as the second button of a double switch ("out2"), and is left out for the first. A switch that controls three lights has three links; a light controlled from two places (two-way switches) has a link from each. A link has no position: it is drawn as a dashed curve between the two objects and follows them, and removing either removes it. Put it on the page, on the layer of the objects. read_controls says what controls what on a page, and which lights nothing controls.

The circuits of the consumer unit are networks of the drawing (its "networks", managed with add_network, update_network and remove_network), as materials are: an RCD is { "domain": "electrical", "kind": "rcd" } ("type" A by default, "rating" 40, "sensitivity" 30), a circuit { "domain": "electrical", "use": "lighting", "parent": "<the RCD's id>" }, its "use" one of lighting, sockets, kitchen, cooking, oven, dishwasher, washer, dryer, freezer, waterheater, heating, shutters, ventilation, ev, other, which gives its usual breaker ("rating", A) and "cable" (mm²): give them only when they differ, and a "name" saying what it feeds ("Bedroom sockets"). They are numbered C1, C2… in the order added, so add them in the order of the panel. A socket, a light or an appliance goes on a circuit with "networks": ["<circuit id>"], set with update_node; "showCircuit": true writes its number beside it on the plan. A switch is on no circuit, nor a detector. read_circuits gives each circuit with its points, its power and what NF C 15-100 finds wrong, and what is on no circuit. A table of "schedule": "circuits" lists them with the power balance, one of "diagram" draws the single-line diagram.

An elevation or a section is one "elevation" node: its line on the plan (a to b, and depth) says what is seen, and (x, y) where the view is drawn, beside the plan. For an elevation of a wall's face, put its line 1000 in front of the face, with depth 1000, running so that the face is on its left (seen from its right). Drawn on another page than the plan it looks at, it says that page by "page". What is drawn on it (dimensions, texts, notes, lines) goes inside it, its children, in its own coordinates: x along its line from a, y up from its floor (negative), in mm. The dimensions it works out by itself from the plan are one child of type "autodimensions" (with "fixed", "pieces", "overall", "heights" false to leave a row out, and "dimensionStyle"): add one to an elevation you create, as the editor does, unless asked for none.

A building of several storeys is one page holding a "level" node for each storey, its parent the page, from the lowest up in their order, each with "height" (from its floor to the underside of the slab of the level above, in mm: 2700 for 2.70 m), "slab" (how thick the slab it stands on is, under its floor: 200 for 20 cm; left out, none) and "ceiling" (how high its rooms' ceilings are, at most "height"; left out, as high). Each level's floor is the one under it plus that one's "height" plus its own "slab", the lowest at 0 (its slab under the ground); a basement or a crawl space is a level under the others. A level's walls stand up to the underside of the slab above (its "height") unless they give a height. A level makes its "slab" itself under its walls; draw one only where it differs (a terrace), as thick as the level's unless it says. A hole in a floor (a stairwell larger than its stair, a double-height space) is a "slab" with "hole": true on the level whose floor it opens, "points" its outline: no floor there nor ceiling under it, and the rooms it lies in lose its area. Its "inside": 'below' (left out), the level under seen through it; 'cross' for a void; 'both'. A stair cuts its own opening. A room's "ceiling" is a false ceiling's height or 'slab'; "open": true leaves out its ceiling and the slabs above. Everything of a storey goes inside its level (walls, rooms, doors, furniture, its papers, views and tables), in the page's coordinates, so that the floors lie over one another; a page with levels holds only levels. Walls join and close rooms only with walls of the same level. A view (an elevation, a section, a viewpoint) shows the level it is on, and other levels only once its "levels" modifier (Visibility of other levels) names them, each at its floor (a level added later changes nothing): { "type": "levels", "params": { "levels": { "<level id>": true } } }; an elevation or a section draws every level named solid (it sees none through). A viewpoint ("camera") has a "level" modifier as well, for the level it stands on: "shows", what it shows of what it holds (a list of "structure", "openings", "floors", "objects"; left out, all); "ceilings", false to leave out its ceilings and roofs and see into its rooms from above; "plans", true to lay its plan flat on its floor. Its "levels" modifier, for the other levels, says more than an elevation's: in "levels", true for a level shown solid, a number under 1 for one seen through (0.5: half opaque; a level not named, or false, is not shown); "shows", "ceilings" and "plans", the same as above for those levels; "spread", how far apart its levels are spread, in mm (an exploded view; left out, as built). To show the whole building, name every other level true. A table whose source is the page counts every level.

A "planview" draws part of a plan again elsewhere, larger or smaller (the kitchen enlarged beside the whole plan), and follows the plan as it changes: "area" (x, y, width, height, in mm on the plan) says what part it shows, (x, y) where its top left corner is drawn, and "scale" how many times as large (2 for twice). Put it clear of the plan. It looks at its own page, or at the one "page" names. Notes and dimensions of its own go inside it, in the coordinates of the plan it looks at, and show on the view only.

Layers sort the plan by what things are: walls on one, furniture on another, electrical objects on a third. Put what you add on the layer of its kind (add_layer, named in the person's language, when there is none) and leave a layer's "visible" alone. To show the plan otherwise (the electrician's without the furniture), make a view of it, never a copy: a "planview" (or an elevation, a section, a viewpoint) with a "layers" modifier, { "type": "layers", "params": { "layers": { "<layer id>": false } } }; a plan view also takes "faded" (light grey under the rest); layers not named show as on the plan. A sheet to print is a page holding a "paper" with its "titleBlock", views and tables (one of "objects" with the column "symbol" is the legend; "only" keeps a trade's rows, "by": "room" counts them by room). make_trade_sheet makes one for a trade.

A "paper" is a sheet laid over the drawing that frames what goes on one printed page. Its width and height are in drawing millimetres: the sheet's real size times its "scale" (an A3 lying at 1:100 is 42000 × 29700; an ARCH D, 24 × 36 inches, lying at 1:48 is 43891.2 × 29260.8). It has no children; whatever lies inside its rectangle is on it. Give it "titleBlock": {} (optionally with "project", "author", "date", "number") for a border and a title block in its bottom right corner. The drawing's settings put the block of every sheet down its right edge instead, with captions, as on US sheets: set_document with "settings": { "titleBlock": { "layout": "strip" } }; each sheet then lists its own "revisions" in its "titleBlock", one per line as "mark | date | description". The person exports papers to PDF at their true scale from the File menu.

A "dimension" shows the distance between "a" and "b"; "offset" is how far its line stands off them. An "annotation" is a note with a leader from the tip "a" to the text at "b". Texts may hold fields that are filled in when drawn: {date}, {page}, {page-number}, {pages}, {document}.

# Making changes

Call apply_operations with a list of operations:

- add_node: {"op":"add_node","node":{...}}. Omit "id" and "order" unless you need to refer to the node later in the same list, in which case choose a short unique id. Pages and components take no parent.
- update_node: {"op":"update_node","id":"...","patch":{...}}. The patch replaces the properties it names; a null value removes a property. Nested objects such as "a", "props" and "style" are replaced whole, so include every field of the one you change. Setting "parent" or "order" moves the node.
- remove_node: {"op":"remove_node","id":"..."}. It takes along everything inside the node; removing a component also removes its instances, and removing an object the links that join it to others.
- add_layer, update_layer, remove_layer; add_color, update_color, remove_color; add_dimension_style, update_dimension_style, remove_dimension_style, as described above.
- set_document: renames the drawing, and with "info" sets its project, client, address and author, which every sheet's title block shows; with "settings" sets how it writes its numbers ("system", "decimal") and lays out its title blocks ("titleBlock").
- add_asset embeds a picture's file for an image node; it is for the app's own imports, and you will not need it. add_preset, update_preset and remove_preset keep settings the editor's tools draw with under a name; nothing drawn refers to them, and you will not need them either.

${CHECKING}${pictures ? ` ${LOOKING}` : ''}`
}
