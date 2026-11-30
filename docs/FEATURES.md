# OpenCalque: features and roadmap

What the app does today, the ten big features chosen to do next and where each stands, and the longer backlog. For how things are built, see [ARCHITECTURE.md](ARCHITECTURE.md).

Last updated: 2026-11-11 (after 1.8.0).

## 1. What exists today

### Drawing
- Lines, rectangles, ellipses and arcs (an ellipse with a start and an end angle), polylines and polygons, straight or curved through their points, text. The Curved line tool draws the curve as its points are clicked; the Spline tool (`Shift+B`) a curve its points pull, as CAD programs draw a spline by its control points (a clamped cubic B-spline), its control polygon shown while it is selected; the Arc tool draws an arc by its two ends and a point it goes through, or a typed radius; the Circle tool a circle by its centre and a point it goes through, or a typed radius.
- **Extend**: the end of a line, a polyline or a wall clicked runs straight on to the next thing in its way (for a wall, the next wall), and again to the one after. **Fillet**: two lines, or two straight walls, clicked near the ends to join (marked before the click) meet at their corner, each cut back or carried on to it, or are joined by an arc of a typed radius (between walls, a curved wall like the first), typed in percent of the largest that fits at the corner, or as a length, the largest offered; two side by side are joined by a half circle, and two nearly parallel rounded at their ends; an end that cannot be joined (pointing away from the corner, facing away) is crossed out, saying why when the pointer is on it. A polyline is taken apart into lines first.
- **Join** (Object › Join lines end to end): the selected lines and polylines whose ends meet become one polyline for each run they make, whichever way each was drawn, closed when the run comes back to its start. **Explode** (Object › Explode into lines): a polyline, a polygon or a rectangle taken apart into a line for each side; groups and components are taken apart by Ungroup, parametric objects by Vectorize.
- **Areas of shapes**: a rectangle, a polygon, a circle or an ellipse selected shows its area and perimeter in the Properties panel; lines and polylines meeting end to end all round show the area they close, without being joined; several shapes selected are added up.
- **Offset**: a parallel copy of a wall, a line, a polyline, a curve, a rectangle, a circle or an arc, at a typed distance or where the pointer says. A wall's copy is a wall like it, its line that far from the first, a curved one round the same centre.
- **Selecting by a box**, as in CAD: dragged to the right it takes what is wholly inside it; dragged to the left, green and dashed, what it touches, by what is drawn rather than by the box around it.
- Exact sizes while drawing: a bar above the tools takes typed lengths, angles, widths and heights, and the shape shows its sizes as you draw.
- Walls defined by a line and a thickness, joined cleanly at any angle where their ends meet. The line is the wall's middle, or one of its faces: walls drawn by their inner face keep it flush whatever their thicknesses, and grow outwards when made thicker. A run of walls closes with a double-click.
- **Thicker or thinner from one side**: drag a face of the selected wall and only that face moves; the other stays, joined walls stay joined, walls that stop against it keep reaching it, and its doors and windows stay in its middle. Ctrl (⌘) moves both faces; Alt ignores snapping, as everywhere. **Longer or shorter** by the line across a free end, the wall keeping its direction.
- **Curved walls**: a wall bent into an arc by dragging the handle in its middle or typing its curve. It joins its neighbours, takes doors and windows, bounds rooms and is measured round its curve.
- Doors and windows that snap onto a wall, cut the opening, adapt to the wall's thickness and slide along it, and are made wider or narrower by dragging either end. Door type (single or double hinged; sliding in front of the wall, single or double; pocket; sliding patio door of two to four leaves, opened as far as said), hinge side, angle, the way it slides; window opening type (casement, tilt and turn, fixed, or sliding with its panes as leaves on rails, a sliding window with its sill at the floor being a glazed sliding door), its leaves opened by their angle or slid as far as said, panes, glazing, sill. A selected door or window shows arrows that turn it over: across its wall to open it to the other side, along it to change hinge. A door or window is set up in Properties before it is placed.
- Settings saved in the drawing for the wall, door and window tools, under a name, picked before drawing: a wall's thickness, material and layer, a door's or window's parameters. Nothing drawn stays linked to them; a drawing kept with its own serves as a template.
- Sockets, switches and wall lights (the Electrical symbols extension) fixed on the face of a wall: placed beside a wall they go on the face on that side, standing out of it, slide along it when dragged, and follow the wall when it is moved, turned, made shorter or thicker. Each stands at a height above the floor (300 mm for a socket, 1100 for a switch, 1800 for a wall light) that can be typed in Properties. Several sockets are side by side or stacked one above the other.
- **Elevations**: the face of a wall seen from in front, made by pointing beside a wall and putting the view down, then drawn from the plan each time: the wall's face at its height, its doors and windows, the sockets and switches on it at their heights, the walls at the corners cut through. It follows the wall when the wall is moved, made thicker, longer or shorter. A socket, a switch or a door clicked in the view is selected on the plan, and dragged there it moves along the wall, and a socket or a switch up and down to its height. The object selected in a view has a grip on each side that can be dragged, whatever it is: its left and right for its width (or depth seen from its side, a door's or window's ends along the wall), its top for its height, its bottom for its underside; what is moved or resized there lines up with the edges of what is beside it, the level lines drawn across what is beside it (under a door, the edges of an oven or a fridge), the walls and the floor; an object inside a group is selected there without going into the group. Anything standing in view (a unit, furniture, a placement of a component) is raised by dragging it up there, which sets its Height above floor (`z`, empty for on the floor).
- **Elevations of the four sides** of a building, from outside, made in one step: with the Elevation tool beside an outer wall, that side, or all four with Shift; a view of each side, across the whole building, put down round the plan with its dimensions.
- **Interior elevations of a room**: with the Elevation tool, inside a room its walls light up, and a click makes a view of each, seen from inside, in a row that follows the pointer to be put down where it is clicked.
- **Elevation markers** printed on the plan: a circle with a triangle pointing the way each elevation looks and its number; one for all the elevations of a room, under its name.
- **Sections**: a cut through the plan along a line, seen from the side its view is put on: the walls crossed cut through, above and below the doors and windows, and the faces behind seen up to a depth, with what is on them and in front of them.
- Elevations dimension the sockets and switches on their face, and draw the furniture in front of it as it looks: kitchen units with their doors, drawers and oven, appliances, the hood and the splashback, beds, chests and wardrobes, from in front, from the side or from behind as each faces the view. Components and the few objects that draw nothing of the kind are boxes of their height.
- **Viewpoints**: someone standing on the plan, looking level a way, drawn as a dot and the lines of what they see, on screen only (never printed). Their view, in a frame beside the plan and set in Properties, shows what they see at eye height; a click in it selects what it shows, to change it there, the plan raised to its heights (walls, doors and windows through them, furniture as its outline raised to its height, ceilings over the rooms), as lines on white, shaded or a depth map, to save or copy as a picture with a short description (how it was taken, the style and the light, copied by its own button), for an image model to render. Objects are boxes of their outline; no object draws itself in 3D yet.
- **The sun** (issue #48): the Sun tool (`Shift+S`, among the room tools) puts down the sky over the plan as a sun-path diagram (the horizon, north, the day's path with its hours, the sun at its hour), set to a day and an hour in Properties or by dragging the sun along its path. It casts the shade of the walls, the ceilings of the rooms and everything standing, raised to their heights, on the ground round the building, and draws the patches of sun on the floors that come in through the doors and windows, cut by the reveals, the furniture and the other wings of the building. Where the building is (latitude, longitude, time zone, first taken from the computer's) is the drawing's, and which way north is on the plan the page's. Several suns compare moments, each with its shade. A viewpoint is lit by a sun of the plan it looks at, with shadows, shaded or in lines.
- **Switches linked to what they control**: the Connect tool (`Shift+C`) links a switch, a dimmer or a push button to each light or socket it controls, drawn as a dashed curve from one symbol to the other, as electrical plans show it, which follows them when they move. The link says what controls what, wired or not (a wireless switch and a smart plug are linked alike); two switches of one light are each linked to it. While the tool is in use, the lights nothing controls are marked; Properties lists what a switch controls and what controls a light. A link is bowed by dragging its middle, and goes on the layer of its switch. Motion detectors, roller shutters and their switches, thermostats and wireless switches can be linked too. "What controls what" is a table to put on a sheet as a legend. Agents read it with `read_controls`.
- Stairs: straight, L-shaped, U-shaped, spiral, each with its own parameters, and resized on the plan by their sides in whole steps: pull the top of a straight stair and it gains steps, its side and it widens. A compass rose for north.
- Washbasins with one bowl or two, whose counter is made longer or deeper by pulling its sides while the bowls and taps keep their size; and a bathtub made longer or wider the same way, its rim keeping its thickness and its drain its size.
- Wall cabinets (meubles hauts), hung on the wall at the height of their underside, dashed on the plan, drawn with their doors in elevations. A wall cabinet can go up to the ceiling, as high as the wall behind it; a tall unit goes there with a filler among its sections.
- **A kitchen made of units**: base units (doors, drawers, a drawer over doors, or an oven, with their worktop or under one of their own), a worktop on its own, tall units made of sections from the floor up (a door, a drawer, oven, microwave, built-in fridge or freezer, an open niche, each as high as said, or a filler taking what the others leave, the lines between them dragged in elevations), a dishwasher and a washing machine, a range hood with a chimney or flat, and a splashback of tiles or plain, all resized by their sides. The hob and the sink sit in the unit their "Below" says.
- In the bedroom, a bedside table, a chest of drawers (in two columns from 1.2 m) and a wardrobe with hinged or sliding doors, beside the adjustable bed. In the living room and the office, a sofa of any number of seats, an armchair, a chair, a high chair for an island or a bar (or a stool), a desk and an office chair, the desk and the seats resized by their sides. A washbasin can have a vanity unit with drawers or doors under it.
- In the kitchen, a hob, a sink and a fridge made wider by their sides: the hob keeps the size of its zones (five from 75 cm, for hobs of 80 and 90), the sink its bowls, with a draining board on either side or none, and an American fridge with two doors stands beside the plain one. In the living room, a corner sofa, its corner on the left or the right, taking a seat for about every 65 cm of each side. For dining, a banquette built along a wall, pulled to any length, a seat for about every 60 cm, its back of cushions or a panel or none, its base closed, with drawers or on legs, an end panel at either end. Under Heating, a radiator made longer by its sides, its sections keeping their width, its valve at either end; the outdoor unit of a heat pump, a gas boiler hung on the wall with its flue, a water heater, a round tank, and a fireplace against the wall, a cassette set in its breast or an open hearth with its slab in front. In the bathroom, a toilet, a wall-hung toilet and a shower tray, resized by their sides, and a shower head on the wall (a column, a slide rail or a fixed head). A washbasin's vanity unit hangs or stands on feet. A single bed and a double bed.
- Dimensions with configurable line, end markers, extension lines, text, font, unit and decimals, and vertical text that reads from bottom to top or from top to bottom; and a separate measure tool that only reads a distance.
- **Dimension styles**: whichever of those settings a style defines, shared by the dimensions drawn in it, each of which may still differ from it.
- Text typed directly on the drawing, on several lines; double-click a text to change it. **Fields** (`{date}`, `{page}`, `{page-number}`, `{pages}`, `{document}`) are filled in when drawn and exported.
- **Line style**: weight chosen as printed millimetres, kinds of line (dashes, dots), and arrows or other ends on lines and polylines; a bar above the tools sets the colour of the lines of the next shapes (the layer's until another is chosen) and the fill of the next closed shapes.
- **Eyedropper**: copy the look of an object to the selection or to the next shapes.
- **Arrange** from the toolbar: stacking order, align and space evenly. The common properties of several selected objects are edited together.
- **Properties panel**: sections that fold and stay folded; the name, layer (picked by its colour) and status (locked, hidden) of what is selected; X and Y, and width and height, on one row, with a lock that keeps the proportions when a size is typed; every placed object (a parametric object, a placement of a component) shows X, Y, Z, its rotation, and W, D, H the same way, then what is its own under its name. Every type reads in that order: Selection, Geometry, its own sections (Material, Ends, Sheet, Group…), its look.
- A guide line across the view while a segment is exactly horizontal or vertical, and a hint bar with the keys that matter for the tool in use.
- Lengths shown and typed in millimetres, centimetres, metres, inches, feet, or feet and inches (7' 6 1/2"); numbers in the panels with a decimal point or comma, as the language writes them or as chosen. **Drawing settings**: each drawing says whether its areas and quantities are metric or imperial and which decimal mark its rooms, tables, dimensions and CSV export write, with the project information of its title blocks and the grid it is drawn on.
- **Papers**: sheets like frames, drawn at a standard format (A5 to A0, or the US sizes ARCH A to E and ANSI A to E, upright or lying, at a drawing scale) or any size, named above their corner, moved on their own over the drawing to frame it, and copied or duplicated with what is drawn on them.
- Walls stay joined: moving a wall or a corner stretches the walls that meet it, and its doors and windows follow; they follow it however a straight wall is changed (an end dragged, a length or angle typed, trimmed), at their distance from the end that stayed.
- Numbers in the panels change by holding Alt and dragging sideways.
- **Transforming** any selection: move it as in CAD with the Move tool, by a point of it put down on a point of something else, both snapped (or by a typed length and angle; Ctrl leaves copies); turn about a clicked point with the Rotate tool (by a base line turned onto a point of the drawing, or a typed angle), mirror horizontally or vertically, scale and nudge, by dragging the grips of the selection box, from the menus or the keyboard. A rectangle or an ellipse is resized like a box, by its corners and the middles of its sides, turned or not, Shift keeping its proportions.
- **Annotations**: a note with a curved, straight or elbowed leader to what it is about, typed in place, with a choice of symbol at each end.
- **Grid lines**: the axes of a building, drawn by two clicks from the text button (G), each with its letter or number in a bubble at one end or both, labelled one after the other (A, B, C or 1, 2, 3) and relabelled by double-clicking a bubble, in dash and dot or any other line. Other lines snap onto them.
- **Corners**: a wall end is a selectable corner shared by the walls that meet there; drag it and they all follow. A corner of two walls can be mitred, rounded, cut off, or have one wall run through. Each line of a wall (its faces, its ends) can have its own look. A wall is cut in two with the Split tool; the two halves show the line between them. A selected wall shows which of its ends are joined, touch a wall without being joined, or nearly meet another; an end can be detached (joined to nothing) or brought onto the end it nearly meets.
- **Rooms**: a room comes by itself in each space walls close as they are drawn (or by a click inside closed walls with the Room tool, the automatic ones turned off in Preferences), with its name and area; its floor, outline, area and perimeter follow the walls. A double-click on its name selects the walls and dividers round it, and a room goes with its walls when all of them are moved. **Dividers** split an open space into rooms without a wall, each part getting its room.
- **Fills**: no fill, a solid colour, or a hatch over a background colour (twenty patterns: lines, cross-hatch and dots; marble veins; concrete, aggregate, gravel, sand, earth, stone, steel, glass, wood and insulation as sections draw them; planks, tiles, bricks, herringbone, basketweave, hexagons and grass for floors and ground; each chosen from a list of pictures and names, which fills in what it is made of, with its sizes and its angle, to change there; or the lines of a .pat file, or shapes drawn on the plan made into a material), chosen in one fill window with a tab for each and a preview of the hatch, whose colour, opacity and weight are set there too. The same window serves shapes, walls, materials, the floors of rooms and the bar above the tools; the Hatch modifier does the same as a modifier.
- **Shared colours**: named colours that objects and layers link to; change one and everything linked follows. Any colour may be see-through (an opacity in the colour window), and may follow the colour of the object's layer.
- **Materials**: the drawing's materials (concrete, brick, insulation, plaster, floor finishes), each with a fill and a hatch, and a default one for walls of no material that cannot be deleted. A wall is of one material, drawn in its look; walls of one material are drawn as one, with a line between walls of different materials; a wall of several materials is several walls side by side, a door or window going through them all. A room's floor may be of a material.
- **Tables of quantities** placed on the drawing, kept up to date: the objects placed, floor areas by material, rooms, walls by material and thickness, doors and windows; columns and their words chosen per table.
- **Dimension chains** along a wall through its doors and windows, made on demand.
- **Heights of openings under their widths** (asked for in #60): a dimension across a door or a window may write its height on the other side of the line, 1,01 over 2,11, as DIN 1356-1 has it; a setting of dimensions and their styles, found by where the dimension's ends are.
- **Marks and tags of doors and windows** (asked for in #60): each may be called by a mark (D01, T-001) and show a tag beside it on the plan with its mark and its width × height; a command numbers them, each kind apart, and the table of doors and windows lists them by mark.
- **Chains of dimensions drawn by hand**: after the first dimension, each click of the Dimension tool adds the next from where the last ended, on the same line, until the last point is clicked again or Esc.
- **Dimensions that follow** what they measure: an end on a corner of a wall, an end of one, a side of a door or window or a point of an object moves with it.
- **Dimensions of the plan** (Dimension the whole plan, in the Properties of the Dimension tool): round the building, in a group, the whole above and on the left, the outer walls piece by piece with their doors and windows below and on the right.
- **Quantities** exported as CSV: room areas, wall lengths, faces less openings and volumes, doors and windows by kind, floors and walls by material, the objects placed.
- **Modifiers**: non-destructive changes to how an object is drawn, stacked and applied in order, that can be switched off or removed at any time: crop, hatch, and repeat (copies in rows and columns); extensions can add more.
- Text can be bold and aligned left, centred or right; words of it can be set apart (rich text) from a bar floating over the text being typed: larger or smaller, bold, italic, underlined, struck through, in another colour.
- Hints and size fields that follow what you are doing: only the next step and the keys usable right now are shown.
- **Snapping** to the points of objects, the centre of a rectangle, a circle, an arc or a closed shape, the middle of a line, the crossing of two lines, the foot of a perpendicular, the line itself (wall faces and their corners included), a line carried on past an end the pointer rested on (extension tracking, dashed), and to the grid, which follows the zoom or, set in the drawing settings, keeps to a spacing of its own with finer lines dividing it (the Japanese module of 910 mm halved); angle constraint, drag handles, exact values in the properties panel.
- **Holding a direction**: while drawing or dragging, an arrow key keeps the wall, line, object or point upright or level, and pointing at a point elsewhere ends it level with that point.
- **Splitting** a wall, a line or a polyline with the Split tool, which shows the length on either side of the cut, so a part can be deleted or changed on its own.
- **Smart guides**: what is moved goes against the facing side of a neighbour in its row first, then lines up with the sides and middles of other objects (a side with a middle only between things of about the same size), and keeps equal gaps with its neighbours where nothing lines up, with lines and gap sizes shown while moving.

### Organising a drawing
- Pages, which can be duplicated with their contents and reordered by dragging, and layers with colour, visibility and lock. **On every sheet**: a title, a logo or a north arrow drawn once, in millimetres of paper, shows on every paper at its own scale, in the corner it was drawn nearest to, with fields (`{sheet}`, `{scale}`, `{page}`, `{project}`…) filled in for each sheet.
- **Groups**: several objects treated as one (`Ctrl+G`, `Ctrl+Shift+G`), nestable; double-click to edit inside, with the rest of the drawing shown faded around the group and snapped to (or the group alone, in Preferences › Drawing). While inside groups and components, a breadcrumb in the top-left corner shows the way there from the page, and any place on it is one click back out; the places just left stay after it, faint, to go back in with one click. A group can be made see-through as a whole, with the Opacity slider in its properties.
- **Components**: a reusable definition with instances that all update together, each instance on its own layer (what the component holds is on none); double-click an instance to edit the component, shown alone or, in Preferences › Drawing, with the rest of the drawing faded around it where it is placed, or ungroup it (`Ctrl+Shift+G`) to turn it back into objects of the drawing. A placed component is stretched wider or taller by the sides of its frame on the plan (Shift on a corner keeps its proportions), and a parametric object can be vectorized into a group of its shapes.
- **Stacking order**: what is drawn over what, pictures included (a plan to trace stays under the floors and walls drawn over it); bring forward or send backward one step or all the way, from the properties panel, the right-click menu, shortcuts, or by dragging rows in the object list (several at once when they are selected).
- A Components panel listing the components of the drawing, with a search, as a list or as pictures, with how many times each is placed: place one by a click or a drag, rename it, open it to edit it (it fills the view, and leaving it brings the view back), delete it after a question; those placed nowhere are faint and can be deleted at once.
- A Structure panel listing the objects, with an icon per kind of object, expandable groups, lock and hide per object. Rows are dragged to change the stacking order, onto a group to put objects in it, and out of a group the same way.
- Cut, copy and paste, including between drawings and windows.

### Reusing and extending
- **Object library**: one searchable, illustrated grid of everything that can be placed: doors, windows, stairs and other parametric objects, and the warehouse libraries, each component taken from one a component of the drawing's own. What the drawing already holds is in the Components panel. Its sections are listed down its left side under Rooms, Building and Drawing, each counting what it holds or what a search found in it; a search looks through all of them. Door and window also have their own toolbar buttons.
- **Component warehouse**: browse libraries of ready-made symbols (furniture, bathroom, kitchen and electrical ship with the app, named in the app's eight languages; the furniture is listed by room: living room, dining room, bedroom, office; each symbol drawn in detail as seen from above), search, and click or drag onto the drawing to place. What is placed is always the library's symbol: one changed in the drawing since it was brought in stays as it is, beside it. Parametric objects are listed among the components of their kind, marked with a badge. More libraries can come from a catalog published on the web.
- **Extension warehouse**: install extensions that add new parametric objects from a web catalog or a file. What ships with the app (electrical symbols, plan annotations, adjustable furniture) is part of it, not an extension: always there, nothing to install or switch on. The adjustable table, bed and shelving are resized on the plan by their sides, like a rectangle. A curtain hangs on its rail against a wall, of one panel or two, drawn as open as said in per cent (its folds gathered at the ends of the rail, as many as when shut), in plan, in elevations and in 3D; a single panel gathers towards the side it is mirrored to. These extensions are data, not programs, so installing one cannot run code.
- Any drawing can be imported as a component library.

### Working from an existing plan
- Drop a picture, a PDF, a drawing or an extension onto the window and it goes to the right place. A picture copied in another program (a browser, a screenshot) is pasted as a picture, on top of the drawing where you are looking, its transparency kept.
- Import a PDF (any one of its pages) or a picture as a background, set its scale from one known distance, and trace over it.
- Import a DXF: lines, polylines, circles, arcs, ellipses, curves and text on their layers, with their colours and weights; blocks as groups, hatches as fills, dimensions and leaders as dimensions and annotations. A DXF laid out as a sheet (from AutoCAD's paper space or SketchUp LayOut) comes in as a paper at its scale, with what each of its windows shows.

### Assistant
- A chat panel that changes the drawing from a description, through the same validated operations as the rest of the app; one undo per request.
- **It knows what is selected**: the selected objects (or wall corner) go with each message, in full and with what they measure, so "this" means what you point at; a label above the message box says what will be sent, and can leave it out.
- Conversations are kept and can be reopened from the selector at the top or with `/resume`; pictures can be pasted or attached; the model is chosen below the message; `/new`, `/model`, `/clear`, `/help`.
- Providers: Claude with an API key, Claude through the Claude Code CLI on the computer (desktop), a local model through Ollama, or any OpenAI-compatible service.
- **It checks its own work**: each edit comes back with what it left wrong (a room that does not close, a wall drawn twice, a door outside its wall), and it can look at the drawing and measure it.

### Agents
- An **MCP server** with the assistant's tools. The installed desktop app is one (`--mcp`), for the drawing open in it, where each edit can be undone: off until turned on in Preferences › AI, which gives the command that connects Claude Code. On files, `npx -y opencalque mcp` (the CLI on npm) or `opencalque mcp` from a checkout.
- In the CLI: `check`, `quantities`, `png` and `guide`. An edit applied there makes the same drawing as in the editor. The CLI is on npm (`npx opencalque`).
- opencalque.com serves `/about/`, `/llms.txt`, `/llms-full.txt` (the format for a model, with an example drawing) and the JSON Schemas at `/schema/`, for search engines and models that do not run the editor.

### Application
- Desktop app (Windows, macOS, Linux) and web app from the same code, with **installers** built and attached to a GitHub release for each version tag.
- A **welcome window** at start (new drawing, open, recent drawings on desktop, or the bundled example) and an **About** window with the release notes, read from `CHANGELOG.md`.
- **Reporting a bug or an idea** from inside the app, without a GitHub account (welcome window, Preferences menu, About, the command list): the report becomes a public issue on GitHub, labelled `from-app`, with the version, web or desktop, system, language and screen, and, if ticked, the open drawing without its pictures, a picture of the drawing area and the app's recent errors. When it cannot be sent, GitHub's new-issue page is offered, filled in.
- In the desktop app on Windows and macOS the menu bar is the window's title bar.
- Two fingers on a trackpad move the view and a pinch zooms; a mouse wheel zooms, Shift with it moves sideways (Preferences › Keyboard shortcuts › Mouse and trackpad: say which you use when a mouse is taken for a trackpad).
- The floating toolbar is set up by dragging in Preferences › Toolbar (or by a right-click on it): buttons and separators moved, tools joined into a list or taken out of one, anything taken out or put back; toolbars saved under a name and switched between.
- A view bar in the corner of the drawing, opened by pointing at it: zoom slider and buttons, the scale seen on screen (1:50), zoom to fit, and the grid, snapping and temporary dimensions switched on and off.
- Menu bar, dockable panels that can be moved, tabbed, floated and closed, a command list (`Ctrl+K`) with every command and rebindable shortcuts, which can be exported to a file and imported back, a right-click menu, preferences.
- Autosave to the drawing's file, which can be switched off. Saving never leaves a half-written file (desktop).
- **Crash recovery**: unsaved work is copied aside as it changes and offered back after a crash. **Backups** (desktop): each drawing is copied before the app first writes over it.
- **Drawings stay readable**: what a newer version adds is kept; a newer format is refused with a message; a drawing with a broken reference opens repaired, with a note.
- A fault in one panel leaves the rest of the window working, and the drawing can always be saved.
- English, French, Spanish, German, Chinese, Japanese, Korean and Turkish.
- Files are readable JSON with a published schema; a command-line tool creates, validates, edits and exports drawings.
- Export to PDF at true scale (one page per paper, with a title block), to SVG, to PNG (2000 to 8000 pixels wide) and to DXF. Chinese, Japanese, Korean, Greek, Cyrillic and Central European text prints in the PDF, in fonts shipped with the app, only the glyphs used embedded.

## 2. The next ten big features

Ranked by how much each one moves the app from "promising" to "usable for real work". Status is as of the date above.

| # | Feature | Status |
| --- | --- | --- |
| 1 | **Component warehouse** | **Done.** Bundled libraries, search, click or drag to place, web catalogs. |
| 2 | **Extension warehouse** | **Done** for data-only extensions (new parametric objects) added from a file or a web catalog; what ships with the app is not one. To the owner, an extension should change how the app works (tools, commands, panels, formats), which is not possible yet: those still have to be compiled in. |
| 3 | **Groups, stacking order, right-click menu** | **Done.** |
| 4 | **Cut, copy, paste** | **Done**, including across drawings. |
| 5 | **DXF export** | **Done** (lines, circles, text, layers), and DXF import: geometry, blocks (as groups), hatches, dimensions, leaders, and sheets laid out in paper space. Blocks do not become components yet. |
| 6 | **Sheets and printing**: paper size, drawing scale, title block, PDF export to scale | **Done**: papers with format, direction, scale and a title block, in the corner or, for the whole drawing, down the right edge with captions and each sheet's revisions, as on US sheets; vector PDF export at true scale, one page per paper. Views of the plan at another scale on a sheet are in the ideas below. |
| 7 | **More drawing tools**: polyline and polygon tool, arcs and curves, typed lengths while drawing, room areas | **Mostly done**: one line tool for lines, polylines and polygons (a double-click closes the shape), typed sizes, room areas, arcs (by three points, a typed radius, or angles), circles by their centre, and curves drawn as they are clicked, snapping to middles, crossings, perpendiculars and lines. An arc is still changed afterwards by its frame and angles, not by dragging its ends. |
| 8 | **Transforming**: rotate and scale handles, align and distribute, mirror, array | **Mostly done**: rotate (a tool, about a clicked point), mirror, uniform scale and nudge for any selection, from grips on the selection box, menus and shortcuts. Align, distribute, a repeat (array) modifier and smart guides while moving are done. One object is made wider or taller by the sides of its frame (a rectangle, an ellipse, a placed component, a stair, a washbasin, a bathtub, a hob, a sink, a fridge, a corner sofa, a radiator, a heat pump, a boiler, a water heater, a fireplace, a banquette, the toilets, a shower tray, the adjustable furniture); several selected together are stretched by their far side when a width or height is typed (walls keep their thickness and stay joined), and scaled evenly by the box's corners. |
| 9 | **Walls as a system**: openings that follow their wall, walls trimmed where they meet mid-span, moving a wall drags its neighbours, rooms detected from walls | **Done**, with selectable corners, joint types, walls of layers and curved walls; temporary dimensions to the walls around a selected wall, door, window or object, typed to move it; flipping a wall or a door with `Shift+Space`, or a door or window by the arrows shown with it; a trim tool; settings saved in the drawing for the wall, door and window tools, picked before drawing. |
| 10 | **Hosted version**: accounts, cloud storage, sharing by link, realtime collaboration | Not started. The data model is prepared for it (see ARCHITECTURE §10). |

## Ideas, in the order they seem worth doing

Agreed with the owner in October 2026. The first was built straight away.

**Walls and structure**
- ~~Corners as selectable nodes, joint types~~ (done)
- ~~Reusable wall types with thickness, fill and layers~~ (done, then taken out in 1.2: each wall carries its own material); ~~walls of materials~~ (done; layers inside a wall were tried and taken out for walls side by side, each of one material)
- ~~Curved walls~~ (done: bent from a straight wall; not yet drawn as an arc with the wall tool, extended or trimmed, or given a dimension chain)
- ~~Automatic dimensions for a run of walls~~ (done); ~~dimensions that follow the wall~~ (done, by position)
- IFC export (walls, slabs from rooms, openings), now that walls have heights and types

**Sheets and output**
- ~~PDF export to scale, with a title block~~ (done)
- Views on a paper: part of the plan, cropped and at another scale (details)
- ~~Quantities as CSV~~ (done); ~~the same tables placed on a sheet~~ (done: tables of quantities, kept up to date)
- Levels (storeys), with the one below shown faintly

**Drawing comfort**
- ~~Smart guides: alignment and equal spacing against other objects while moving~~ (done); the same guides while drawing and resizing
- ~~Align, distribute, a repeat ("array") modifier~~ (done); a live mirror modifier
- ~~Snapping to midpoints, perpendiculars and intersections~~ (done, with the nearest point on a line); tangents and the quarter points of circles
- ~~Eyedropper~~ (done)
- ~~Fills made of a picture~~ (done: a picture is a pattern, laid in rows, sized, moved along and turned, #49)
- ~~A pattern builder: hatches from families with their sizes, from shapes drawn and selected, and read from .pat files~~ (done: set where a hatch is used, in the fill or the material). Next, a material's pattern where it is cut told apart from its surface (a floor seen from above, a wall in elevation); fills of colour in the cells of a tile, and joints of a width (two lines); the .pat file of a pattern written out
- ~~Trim for lines~~ (done: the trim tool, for walls, lines and polylines); ~~extend and fillet for lines~~ (done: extend for lines, polylines and walls; fillet for straight lines and straight walls, not yet polylines)
- ~~Offset~~ (done: the offset tool, for walls, lines, polylines, curves, rectangles, circles and arcs; not groups or other ellipses, and a shape that would fold over itself is refused rather than trimmed)

**Import and sharing**
- ~~DXF import~~ (done, with blocks as groups); blocks as components
- ~~PNG export~~ (done)
- A live demo on GitHub Pages; ~~downloadable installers~~ (done, unsigned by choice); ~~automatic updates~~ (done on Windows and Linux; macOS is told of a new version)

**Assistant**
- A preview of its changes to accept or refuse before they are applied
- "Trace this scanned plan": finding the walls in a picture
- ~~An MCP server, so outside agents can drive a drawing~~ (done, on files and on the open drawing)

## 3. Backlog, by area

Not ranked within an area.

**Drawing and editing**
- ~~Rich text~~ (done: parts of a text in other sizes, weights, slants and colours); angular and radius dimensions; dimensions that follow what they measure.
- Dimensions written as DIN 1356-1 has them, in metres from 1 m and centimetres below, the millimetres raised (2,01⁵, 36⁵), as a unit of dimension styles; a chain of dimensions made by drawing a line across walls, through every face and opening it crosses (asked for in #38).
- ~~Extend and fillet for plain lines~~ (done), ~~fillet for walls~~ (done); fillet for polylines (they hold no arc); extending to circles and arcs; boolean operations on shapes.
- Construction lines: endless lines through two points to draw against, never printed (asked for in #17).
- Smart guides while drawing and resizing; snapping to tangents and the quarter points of circles.
- ~~Select similar; select by layer or type~~ (done, and by material); find and replace text.
- ~~Lock aspect ratio; non-uniform scaling~~ (done for rectangles and ellipses; a selection of several is stretched by a size typed, scaled in proportion by its corners); ~~numeric move and copy~~ (done: the Move tool takes a length and an angle, and Ctrl leaves copies).

**Architecture**
- Columns, beams, slabs, roofs in plan (roofs seen in elevations too, made from the walls or drawn, asked for in #39); curtain walls.
- Curved walls drawn directly with the wall tool, extended and trimmed, and dimensioned along their curve.
- ~~Schedules of doors, windows and rooms placed on a sheet~~ (done, with floors, walls and materials); ~~a mark drawn beside each door and window on the plan, the table of doors and windows by mark~~ (done, #60); a table of each wall one by one; a tag that can be dragged away from its door.
- Walls of materials: a command that lays a lining against a face of the selected wall; walls laid against one another moved together.
- Floors and ceilings in elevations and sections, a floor lowered or raised in part of a room included, and columns seen in them (asked for in #17 and #18); faces at an angle in sections.
- What a view sees drawn fainter the further it is from its line, so that depths read apart, as an option of the view (asked for in #18).
- Electrical and other networks (water, drainage, heating): ~~links between a switch and the lights it controls~~ (done: control links, by function, not cabling); next, circuits (which breaker each object is on, the load of each, the counts NF C 15-100 asks), then runs of cable or pipe with their lengths, and the same for water, drainage and heating (ARCHITECTURE §10).
- More stairs: winders, landings of any shape, handrails, break line.

**Components and extensions**
- A richer library, drawn like the furniture already there (ARCHITECTURE, "How the symbols are drawn"); sized pieces as parametric objects. Living: three-seat sofa, rectangular coffee table, TV unit, rugs, plants, piano. Dining: round table with chairs, chairs at the ends of a table, sideboard, bar stool; a corner banquette. Kitchen: units of any width, corner, wall and tall units, dishwasher, oven, hood, gas or induction hobs, island with stools. Bathroom: walk-in shower and quadrant tray, glass screen, corner and freestanding baths, vanity unit, towel radiator, bidet, urinal. Bedroom: bedside table, chest of drawers, wardrobe with hinged or sliding doors, dressing table. New rooms: children's room (cot, bunk bed), entrance (coat stand, shoe cabinet), laundry (dryer, stacked washer-dryer, utility sink), heating and plumbing (floor drain, air conditioning, the indoor unit of a heat pump), outdoor (trees, shrubs, hedge, garden table, sun lounger, parasol, barbecue, pool), garage (cars, parking space). Office: L-shaped desk, drawer unit, meeting table. Architecture: columns, shaft, lift, ramp; pocket, folding and garage doors; skylights. People seen from above, and the 1500 mm turning circle of a wheelchair.
- Component properties that vary per instance (text, sizes, visibility of parts); swap one component for another.
- Favourites in the object library.
- Publishing: package a library or extension and submit it to a public catalog; versioning and updates for installed extensions.
- Extensions that add tools, commands, panels and import/export formats, loaded at runtime in a sandbox with declared permissions.
- Translations of the extensions' own texts beyond what they carry.

**Import and export**
- DWG import; IFC export; ~~PNG export at a chosen resolution~~ (done).
- Straighten and crop a scan; trace a scan automatically.

**Assistant**
- Approval before applying changes, with a preview; edit history per request.
- Rendering of formatted replies.
- Tracing an imported plan into walls with a review step; checking a plan against rules (door widths, room sizes).

**Application**
- ~~Dark theme~~ (done); touch and pen input; high-contrast mode.
- ~~Crash recovery~~ (done); version history.
- ~~Automatic updates~~ (done on Windows and Linux; macOS, unsigned, is told of a new version and offered its page); ~~file association for `.opencalque`~~ (done, macOS included).
- Performance on drawings with tens of thousands of objects (caching per object, then GPU rendering).
- ~~Automated interface tests~~ (done for the main paths, `pnpm e2e`); more of the panels.
- More languages, right-to-left support.
