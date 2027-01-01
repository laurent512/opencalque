# Changelog

What changed in each version of OpenCalque. The app shows this list under About, and the text of
a version becomes the description of its release on GitHub. Newest first; one `## version — date`
heading per version, then `### New`, `### Improved` or `### Fixed` with one line per change.

## Unreleased

### New
- A title block of your own: File › Drawing settings › Title block › One of your own starts from one to change (Edit the title block), drawn once in millimetres of paper and set in the bottom right corner of every sheet, inside its border. Take one from a file… brings in that of another drawing, or one drawn in a DXF. In its texts, fields say each sheet's own: {project}, {client}, {address}, {author}, {sheet}, {page}, {scale}, {format}, {date}, and two new ones, {number} and {revisions}. Older versions draw their own block in its place, and keep yours in the file.

### Improved
- While what is on every sheet, or the title block, is being edited, the path in the top left corner starts with the page, and a click on it goes back.

## 2.32.0 — 2027-01-01

### New
- A Mirror tool (N, with Rotate, Move and Copy): click two points of an axis, and a mirrored copy goes on the other side, the original kept; with Alt, the selection itself is mirrored.
- Sheets can be dragged into the order they print in, at the Sheets step of a PDF export; the order is kept with the drawing.
- Circuits: a Circuits panel (View › Panels) lists the circuits C1, C2… under their residual current devices, with use, breaker, cable, the points on each out of what NF C 15-100 allows, its power and a warning in amber (too many points, a cable too small for its breaker, an appliance that needs a circuit of its own, an RCD of the wrong type, more than 8 circuits under one); a click selects its objects.
- Every electrical object and appliance has a Circuit in Properties, for several at once, with New circuit, and Circuit on plan writes "C3" beside its symbol; while the Circuits panel is open the plan is coloured by circuit, and what is on no circuit is marked.
- Two new tables to put on a sheet: the circuits with the power balance, and the single-line diagram of the consumer unit; the electrician's trade sheet has both, and the electrician expert can put objects on circuits.
- Fifteen objects for offices in the object library: a reception counter, a waiting bench, an L-shaped desk, a window counter and a high table with stools, a table with benches, a meeting booth, a phone booth, a filing cabinet, a cabinet, lockers, a copier, a water cooler, a whiteboard and a projection screen, each drawn on the plan, in elevations and in 3D (#84).
- Shift held while dragging what is selected moves it level or upright only, whichever way the pointer has gone further, pressed before the drag or during it. A click with Shift on something selected still takes it out of the selection, now when the button is let go.
- A table of areas added and taken away, for a permit: each closed shape or room marked under Area in Properties (Add it, Take it away) is listed by its name, with how it is worked out (5.80 × 0.75) and its area, and the total is what is left (Object library › Tables of quantities, #88).
- The Door tool shows the ways a door can open as pictures in the bar above the tools: the one chosen is kept from either side of a wall, and for the next doors, until another tool is taken. By the pointer, the first choice, opens it to the side of the wall the pointer is on, as before.
- A Stair button under the arrow of Door in the toolbar, beside Window and Roof: its shape (straight, L-shaped, U-shaped, spiral) is chosen in the bar above the tools, with its width (a spiral's radius), the way it turns and whether it goes up or down, kept for the next one.

### Improved
- The Trim tool cuts rectangles and polygons too, leaving them open; clicked where nothing crosses them, they lose the side clicked, as does a polyline nothing crosses.
- A DXF export lists the drawing's layers to tick, hidden ones too; furniture and components are written as blocks, one for each model, inserted wherever they are placed.
- The drawing check looks at stairs too: a stair whose flight goes through a wall, or that overlaps another stair or a floor opening on its plan (unless they are the same stairwell), is listed in the Problems panel (File › Check the drawing) and told to the Assistant after its edits (#153).

### Fixed
- A command typed as soon as the command palette (Ctrl+K) opens is the one run: the palette sometimes cleared what was just typed, and Enter then ran another command.
- Stopping the Assistant in the desktop app says Stopped, no longer that the service could not be reached (Ollama and other services).
- The Assistant still sees a picture attached earlier in a conversation after the model or the thinking effort is changed, the conversation reopened or the app started again.
- When a model spends its whole answer thinking and writes nothing, the Assistant says so and suggests a lower thinking effort, instead of ending as if it had finished; a reply cut off for running out of room is said to be cut off, and kept in the conversation.

## 2.31.0 — 2026-12-26

### New
- A star and a number typed in a length is that many main lines of the drawing's grid: with a grid of 910 mm, `*2` is 1820 mm (Drawing settings › Grid › Always the same).
- The Assistant applies its changes as it makes them, and each request is undone in one go: from the line of what it changed under it (a click shows it on the plan, ↶ undoes it), with Ctrl+Z, or with ↺ beside one of your messages, which puts the drawing back as it was before it. A shield beside the message field switches to Ask for approval, where each change comes as a card with what it adds, changes and removes and the problems it would make, shown on the plan as soon as it is made, to approve as one step or decline.
- The Assistant brings in experts, in beta: a client’s adviser, an architect, an interior designer, a kitchen designer, a lighting designer, a heating engineer, an electrician, a plumber and a landscape designer, each working on the layer of its trade and only on what is of its trade, passing needs to the others, pinning notes on the plan room by room, and proposing cards to approve. Write to one from the picker at the start of the message field’s buttons or with @, or let the Assistant choose. Preferences › AI › The team shows what each is told of its trade, what it may change and the standards it follows; there you can rewrite its instructions, change its colour or leave it out.
- The Assistant and its experts are seen at work: a cursor in their colour on the plan with a label saying what they do, what they draw appearing as the cursor reaches it (View › Show the experts’ work).
- What an approved proposal adds or changes says who made it at the bottom of Properties, with the date and the proposal; Edit › Select what was added by selects it, and File › Drawing settings clears it from the drawing.
- Each expert prepares the plan to hand its craftsman, as a card: a page named after the trade with an A3 sheet, the plan seen through its layers (the electrician’s without the furniture, the lighting designer’s with the furniture faded), the legend with its symbols, the quantities by room, what controls what, the mounting heights and a line saying the plan is indicative; for the kitchen, the kitchen larger with an elevation of each wall it fits out. Its objects are first put on their trade’s layer. Preview it large, then open its page or export it as a PDF. Also in the command palette (Prepare the plan of a trade), on the command line (`opencalque sheet electrical plan.opencalque`) and for agents (`make_trade_sheet`).
- A table of objects can count them room by room: a column for each room and one for what stands in none. Older versions draw it without the split.
- A plan view can fade a layer, drawn light grey under the others: its eye in the view’s layers goes from shown to faded to hidden. Older versions show the layer whole.
- Experts the Assistant brings in for one request work side by side, each with its cursor on the plan (with Claude and services compatible with OpenAI; one after the other with the Claude CLI and Ollama).
- Cards that clash say so: touching the same objects, putting objects in the same place, or making a problem together. See both shows the two on the plan in their colours, Ask for arbitration asks the Assistant to decide, and Approve anyway puts the other out of date until it is undone.
- Approve all, above the message field and in the command palette, approves the cards waiting in order, each after those it goes on from, and stops at the first in conflict.
- The names at the head of the Assistant panel show only what one expert said, and open its file with a right-click: its cards, the needs it sent and received, its notes.
- A gauge in the head of the Assistant panel counts the tokens of the last request and of the conversation, speaker by speaker.
- Preferences › AI › Economical coordinator has the Assistant coordinate its experts on Haiku, the experts keeping the model chosen.
- A card previewed shows in the 3D, raised with the building in its expert’s colour, with the experts’ cursors and notes; elevations on the page show it too.
- An object the Assistant or an expert speaks of shows in the conversation as a label with its name, which a click selects and shows on the plan, in place of its id.

### Improved
- An empty conversation of the Assistant welcomes you with what it does and its team of experts, a click on one writing to it; a New conversation button beside the list of conversations; the experts offered after @ show their icons.
- The model button of the Assistant opens a picker like Claude’s: search every provider’s models, the providers set up down its left (+ sets up another), switch provider by choosing one of its models.
- “Set it up in Preferences”, in the Assistant panel with no provider, opens Preferences on the AI page.
- The Assistant's conversation goes request by request: the Assistant answers, an expert it brought in answering in the thread in its colour, two or more brought in shown as one discussion (an arrow unfolds who said what to whom), and at its foot what it changed, with the cards to decide on when it asks for approval; what one trade needs of another, the Assistant passes on itself.
- The Assistant has a colour of its own, a rose, in its replies, its cursor and its previews; a spinner shows who is at work, the Assistant or an expert, instead of “Working…”.
- What the Assistant says in a row is one bubble under its name, its work shown as an assistant of code shows it: “Thought for 17 s”, one line of what its tools did (“Added 25 objects and looked at the drawing”), what it says between them, “Working for 42 s” under it, then the whole folded under “Worked for 1 min 15 s” with only its answer shown, a click opening it; what it thinks is folded under one line, opened with a click, and with the Claude CLI its reply comes as it is written and its tokens are counted.
- Preferences › AI switches on the services you want (Claude, the Claude CLI, Ollama, another service), each with its settings; the model is chosen beside the message among those of every service on.
- Window and Roof are under the arrow of the Door button in the toolbar, which shows the one used last: one button instead of three.
- The name OpenCalque at the top left of the window is set a little less bold.
- Preferences › AI: a button beside the model list of Ollama or another service fetches its models again, and says when the service did not list them.
- Desktop app: Preferences › AI has a Proxy field (HTTP or SOCKS5) through which the app reaches the network, the assistant and the check for a new version alike. Left empty, it follows the system's proxy; local addresses never go through it.

### Fixed
- Two walls of different thickness meeting nearly in line now step from one thickness to the other at the joint, whichever way they turn, instead of sometimes being drawn as a long taper.
- Stopping the Assistant while it thinks with the Claude CLI stops it at once; on Windows the CLI went on until it had finished.
- In the Assistant, choosing a model in the model picker closes it.
- Preferences › AI: while the models of a service cannot be fetched, the model is typed in a field, which says the service did not list them.

## 2.30.0 — 2026-12-23

### New
- Railings have a third style, **Posts**, beside Solid panel and Glass panel: a metal handrail over a lower rail on posts, with upright bars between them, drawn on the plan, in elevations and in 3D. Railings of posts share a corner post with railings of posts, never with a railing of glass.
- Several drawings can be open at once, each in a tab under the menu bar: New (the + of the tabs), Open, a recent drawing or a drawing dropped on the window opens in a tab of its own, each keeping its own undo history and view, renamed by a double-click on its tab; File › Close the drawing (Ctrl+W) closes one, Ctrl+Tab goes from one to the next in the desktop app.
- The bar above the tools keeps the settings of the tool as they were when it was chosen: the length and angle of the side being drawn come on a row of their own over it at the first click, rather than among them. Tools that come in several kinds have them as modes, chosen first in that bar, which keeps the width of the widest mode so that the choice never moves: dimensions, curves and room dividers as before; Slab, a slab or an opening in the floor (the tool that was beside it); Opening, in a wall (at first) or a slab, for what goes through; a new Slot tool beside it, in a wall or a slab, for what is cut in without going through (slots, channels, pits), which Opening no longer offers; Window, in a wall or in a roof; and a new Roof button beside it, a roof or a roof opening (the Window button's list is gone). Opening's Wall mode places a numbered opening through a wall (WD, DIN 1356-1) with a click in it, as a window goes, its Width, Height and Underside height typed in the bar too; Properties lists only the types of the mode chosen, and each mode keeps what was set for it.

### Improved
- The Assistant's replies are drawn as Markdown: bold, lists, code and tables (a list of rooms and their areas).
- The Assistant writes everything in the person's language, the short notes between its steps included.

### Fixed
- The Assistant no longer stops after 16 steps: it keeps working while its changes succeed, stops after five invalid changes in a row, and shows why a change could not be applied; Stop interrupts it at once (#130).
- In the desktop app, a drawing double-clicked while OpenCalque is open opens in a tab of the window already open, rather than in a second copy of the app that did not share the preferences changed in the first.

## 2.29.0 — 2026-12-22

### New
- The Window button of the toolbar has a list: Window, Roof window, Roof and Roof opening.
- Roof windows: in that list and in the object library, a window set in the slope of a roof, placed over a roof on its plan and turned down the slope; its Width across the slope and its Length along it; in 3D it goes through the roof and the sloping ceiling, and lets the light in.
- Roof openings: in that list, drawn by two corners where a storey above goes up through a lower roof; in 3D the roof is cut out there, and the walls and ceilings under it stay at their height.

### Improved
- A roof placed from the Window button's list or the object library fits itself over the building under the pointer, its walls lit before the click; elsewhere, or with Alt, it is placed as it is. Once placed, it is selected and the tool goes back to the pointer, as after a roof opening.
- On a computer without a graphics card (a virtual machine, a remote desktop), the 3D keeps up: it is drawn at the size it is shown rather than twice as large.
- A value dragged with Alt while the 3D is shown (a door's angle, the opacity of the levels seen through) follows the pointer more closely: the 3D is drawn at the size shown until it is let go, then sharpened.
- A DXF export stays editable in a CAD program: lines and curves are polylines (the outline of the walls one closed polyline round them), patterns are hatches that carry their pattern, and dimensions are dimensions, in a dimension style named after the drawing's, whose value follows when they are stretched there. Each object of a group goes on its own layer, and layer names keep their spaces. A DXF made before is written differently, much smaller where walls or floors are hatched.
- Dimensions read from a DXF take the look of their dimension style (ticks, text size, unit), not only what each dimension changes of it.

### Fixed
- Roofs in 3D no longer show stray lines across their eaves and gable edges.

## 2.28.0 — 2026-12-22

### New
- The Assistant's model button also sets how hard the models of Ollama and other OpenAI-compatible services think: a slider from Off to High under the list of models, or Auto to leave it to the service. The level chosen shows beside the model's name.
- Railings come in two styles, chosen in the Railing tool's bar and, for a railing drawn, under Appearance in its Properties: **solid panel**, as before, or **glass panel**: a glass balustrade on metal posts with a handrail on top, drawn as glass on the plan, with its posts and handrail in elevations, and as a see-through panel with a metal handrail and posts in 3D. At a corner of glass railings the glass and the handrail are mitred, sharply at an acute corner, and one post stands at the corner; a post at a free end is flush with it.

### Improved
- Curved line and Spline are one tool, Curved line (`Shift+L`): two icons in its bar choose whether the curve goes through the points clicked or is pulled by them, as a spline. `Shift+B` no longer opens a tool of its own.
- Scrolling up in the Assistant while a reply or the model's thinking is being written keeps your place instead of jumping back to the bottom.

### Fixed
- In the desktop app, the Assistant reaches Ollama and other OpenAI-compatible services again: since 2.27.0 every request failed, and Test connection said the service could not be reached.
- A long line of the model's thinking no longer widens the Assistant panel.
- The bar of sizes above the tools in the Railing tool (thickness, style, height, reference line) wraps inside a narrow drawing area as the toolbar does, instead of running under the panels at its sides, and its field names stay on one line.
- Changing walls, doors or shapes on one level no longer moves the dimensions at the same coordinates on the other levels (or on other pages and components): each dimension now follows only what moves on its own plan.

## 2.27.1 — 2026-12-21

### Improved
- In 3D a roof is a shell over its slopes: the walls under it stop at its underside, and those as high as its eaves rise to it, so the gable ends are closed up to the ridge and the windows in them show.
- In 3D the ceilings of the rooms under a roof follow its slopes up to the ridge; a false ceiling stays flat at its height where the roof is higher.
- Drawing walls one after another, the next corner lines up with the first and the last ones placed, and goes on parallel or square to the walls drawn, so that a rectangle closes square, at any angle.
- Alt-dragging a number goes on past the edge of the window and of the screen.

### Fixed
- In a garden with a wall round it, viewpoints show the trees and the garden wall: every tree that did not reach the house was left out, as if it belonged to another plan.
- A garden closed by a wall round the house is open to the sky: it was roofed over at the house's height, in 3D views and in the sun's shade, which put the whole garden in shade and cut its trees.
- In 3D a door or a window set higher than the roof over its wall is cut by it rather than coming out through the slope.

## 2.27.0 — 2026-12-21

### New
- The floating toolbar can be put away by the arrow at its end, and brought back by the arrow left in its place or by View › Show toolbar. It stays put away until brought back.
- **Railing**, in the list of the Wall button: a solid balustrade along a balcony, a terrace or a stair, drawn corner by corner as walls are, 5 cm thick and 1.10 m high unless set otherwise, of a material of its own. It stops flat against the walls it meets without joining them, closes no room and is left out of the walls in tables of quantities. Versions before this one open a drawing with railings as ordinary walls.
- The Assistant shows what the model thinks before it answers or acts, folded to one line above its reply that shows its latest words while it thinks; click it to read it all. This works with Claude and with the models of Ollama and other services that give their reasoning (DeepSeek, Qwen, gpt-oss…).

### Improved
- Replies of models served by Ollama or another OpenAI-compatible service now appear as they are written.

### Fixed
- The floating toolbar stays whole when the panels on both sides are widened or the window is narrow: it is no wider than the drawing area, and its tools wrap onto another row instead of running under the panels, where they could not be reached. The bar over it, with the sizes of a shape being drawn, stays above it.

## 2.26.2 — 2026-12-19

### Improved
- A stair says in full, in Properties, what each of its sizes is: its width, its number of steps, their height and their depth. How many steps it has stood under D, beside its width, as if it were a depth, and the gap between the flights of a U-shaped stair under W. Steps too high or too low to climb with ease (over 19 cm, under 15) are marked beside their number, with how many steps would be right when the pointer rests there.
- The sizes of a stair are laid out as they depend on one another: what is decided of it, its width, its length (new there, for a straight stair) and its height, under Geometry; its steps, which share them, under Steps, their number and their depth, with how high each comes to beside the heading. While one is typed in, those it will change are outlined and a line beside the panel says what changes and what stays; once changed, they light up a moment.
- A stair given more or fewer steps in Properties takes the same room on the plan: its steps are shallower or deeper, and a straight one keeps its length, where it grew by a step for each. An L-shaped one keeps the length of each flight to within a step. A tread depth typed sets how many steps it has in that room, as near to it as whole steps come; to make a straight stair longer, type its length or pull its end.
- Pulling the end of a stair on the plan makes its treads deeper or shallower, and no longer adds or takes away steps, which changed the height of every step: how many it has is set in Properties. An L-shaped stair moves its turn among its steps as one of its flights is pulled.
- The nosing of a stair is a percentage of the depth of its steps, from 0 to 50, which stays as the steps are made deeper or shallower. More than half a step could be typed in millimetres, and was drawn as half without a word.
- What the sizes of a stair measure is drawn: with one selected, rest on the ⓘ beside Selection, in Properties, for its step height, the depth of a step, its nosing, its height and its width, on a small picture of a stair of four steps. What only changes how it is drawn on the plan (its steps numbered, its break line) is in a section of its own, On the plan, apart from what it is and measures.
- The steps of a stair are counted as plans count them, one for each rise: a landing is one, and the last is the floor it comes up to, so that its height is its number of steps by their height. The number in Properties is one more than it was, two for a stair that turns; the stairs themselves do not change. Numbered on the plan, a stair has its landing numbered too, and its last number on the floor it arrives on: plans already numbered change.
- A corner of a slab or of an opening in the floor, dragged, lines up with the other corners of its outline, and with those of the other slabs and openings in sight, the levels drawn faint included: upright from one, level with another, or both at once, with a line from each showing it. A corner of a polyline lines up with the others of its outline too. With Shift, a corner of a slab is held to the way its sides go, as a polyline's is.

### Fixed
- A height that follows its level (Auto), dragged with Alt in Properties, stopped at its first step: it goes on with the pointer.
- A stair whose steps are higher than the slab it comes up to is closed up to the underside of that slab, in 3D, elevations and sections: its last rise left a gap between its top tread and the floor above, through which one saw. Stairs of open treads, on stringers or fixed into the wall, stay open.

## 2.26.1 — 2026-12-18

### Improved
- A level added to a building, or made of a page, stands on a slab of 20 cm, or as thick as that of the level it is added to, so that its floor is solid in 3D: with no slab, the rooms under it showed through it. The rooms keep their height, and the levels above go up by the slab. Levels already drawn stay as they are: their Slab, in Properties with nothing selected, gives them a floor. A drawing with a level added this way opens in 2.23 or later.
- A stair on a level climbs from floor to floor, the slab between them included, and follows the heights of the levels as they change: its Height, in Properties, says what it takes, and one typed there is kept. Stairs already drawn whose height was never typed follow their levels too; their steps stay as many, each a little higher.

### Fixed
- Stairs go through the slabs: one drawn on both of its floors, up on one and down on the other, left the slab closed in 3D; one going down left the ceiling under it closed, stopped short of the floor below, and was shut in a stairwell of its own though the level below was shown. Sections show the slab open where a stair goes through it.
- A stray triangle of floor no longer covers part of an opening in the floor when a stair comes up inside it, in 3D.
- A tag follows the size of the door, window or stair it names as it is changed.
- What is selected is dragged before what is beside it: pressing a corner of a slab or of a shape, an end of a dimension, or an object in the corner of a room took the corner of the walls near it instead. Of several handles close together, the nearest to the pointer is taken.

## 2.26.0 — 2026-12-18

### New
- Preferences › AI › Assistant can test the connection to the model: one short message is sent, and it says whether the model answered or why not (a key refused, an address that does not answer, a model unknown or without tool calling).
- For Ollama and OpenAI-compatible services, the model is chosen in Preferences from the list the service reports; it can still be typed when the service does not give one.
- Openings in the floor (Trémie in French), a tool beside Slab: a hole in the floor of a level, drawn by its corners (a stairwell larger than its stair, a void over a hall), or the whole floor of a room double-clicked (a double-height space). On the plan, what stands on the level under it is drawn in it, faded and printed too (the stair coming up), or a cross as for a void, or both, chosen in its Properties; the rooms it lies in leave it out of their area, on the plan and in tables of quantities; in 3D and in sections, no floor there nor ceiling under it. Drawings with one are saved in format 19, which 2.25 and earlier refuse to open.

### Improved
- The tools listed under a button of the toolbar say what they do when the pointer rests on them, as the button does, in a tooltip beside the list rather than over the tools under it.

### Fixed
- Duplicating a level, or a page, that has links on it (a switch to its lights) no longer fails with "a link joins objects of the one it is on": the copy's links join the copied objects. So do those of a group duplicated with what it links, and of a component's instance taken apart.
- An elevation shows the objects of a library imported while the drawing is open as soon as it is imported: views already drawn left them out until something near them was moved.
- Text selected in the assistant's replies, or in a window, is what Copy copies (its key or Edit › Copy), even with something selected in the drawing; on macOS, Cmd+C copied nothing from there.
- In the dark theme, what is typed in the assistant's prompt and in every box of several lines is light on the dark field; on macOS it could be black.

## 2.25.0 — 2026-12-18

### New
- Layers are put in another order by dragging them in the Layers panel, and a right-click on one shows only that layer, or hides only that one.
- Boxing (Coffrage in French), in the object library under Architecture: a box of plasterboard round a beam, lintels or pipes, of the width and height you give, at its height above the floor to its underside, its ends and long sides dragged as a wall's. Add a boxing, in a lintel's Properties, puts one round the lintels selected, however they lie, its top flush with theirs. It is grey and see-through on the plan and in elevations, what it hides showing through, and a block in 3D.
- A lintel is made longer or shorter by the line across either end, and wider or narrower by a long side (a wood or concrete one), as a wall is; a boxing too.
- To demolish, a new material under Renovation: yellow and hatched, as plans of works show what is to be taken down.

### Improved
- A modifier's switch is a small on/off switch instead of an eye, which was taken for the eyes of a view's layers.
- Adding a modifier opens the Modifiers section of Properties, if it was folded.
- The sections of Properties slide open and shut, as a modifier does.
- What only means something with the value of the field above it is set in under it, a thin line down its left: a door's hinge, split and open angle under its type, a window's under its opening, a roof's pitch under its shape, a tag's arrow under Show, a sun's shade colours under On the plan, and others.

### Fixed
- Esc in a field of Properties no longer does nothing: it leaves the field (dropping what was typed and not yet entered) and, when nothing was typed, lets go of the selection as on the plan, so that a plan view gone into is come out of with Esc after changing something in it.
- The height above the floor of a lintel shows the height it is drawn at (2.50 m unless set), where it said Floor.

## 2.24.0 — 2026-12-18

### New
- A modifier can be given to other objects: drag it by its name onto them, on the plan or in Structure, or click its name, copy it (Ctrl+C) and paste it on the objects selected (Ctrl+V). A crop or a hatch lands on each where it was on the first.
- The Layers panel can be searched (the magnifier), and its "···" menu shows or hides every layer at once.

### Improved
- A new layout of the panels: Pages, Layers and Structure on the left, each in full; Properties on the right, over the Assistant, Components, Materials, Colours, Dimension styles and Problems. A layout already arranged is kept: View › Reset the panel layout gives the new one.
- Adding a page or a level opens its name, ready to type.
- The height ladder in 3D leaves out the levels the 3D does not show, and gives only the name and total height of the levels other than the one shown; point at one to see and change its slab, ceiling and void.
- The mouse wheel zooms the plan while something is being dragged, also when the pointer is over a view's name or over the Pages panel, to see where to put it down on another page.
- The Plan view tool has a shortcut, Shift+F; Fillet moves to Shift+J.
- A view's Layers modifier lists its layers closer together; those hidden in the view are faint rather than struck and bold, and a click on a layer's name shows or hides it, as its eye does.

### Fixed
- A view, a plan view or a 3D view dragged by its name or its frame keeps up with the pointer after zooming out during the drag, instead of moving more slowly.

## 2.23.0 — 2026-12-17

### New
- Slabs: the Slab tool, beside Column, draws a floor by its corners, or under a room double-clicked, out to its walls, as thick as you like and at any height; it shows on the plan as a thin outline filled with its material where no room covers it, cut in its material in sections, as a band in elevations and as a solid in 3D, so that floors read between levels. A drawing with a slab opens only in this version or later, as does one with a level's slab or ceiling, or a room's own ceiling height.
- Drag anything on the plan onto a page in the Pages panel: let go on the page and it goes there at the same place; hold a moment and that page opens with it under the pointer, to put it down where you want.
- A plan view can be put on a sheet of its own, still showing its plan, and Plan on page in its Properties changes which plan it shows.
- A level has a slab under its floor, a ceiling height and a void over the ceiling, set in Properties, with their sum, its total height: its walls go up to the slab above, and its slabs and rooms' ceilings follow it unless they say otherwise.
- A room may have a ceiling height of its own (a lowered ceiling), drawn in 3D, and the Problems panel says when it is over the slab above.
- In 3D, a height ladder (Show height ladder in the 3D settings, on by default) stands a dimension line beside the building, each level's slab, ceiling and void with its number, typed or dragged with Alt there, and what each measures laid over the building as it is pointed at.
- A level with a slab thickness makes its own floor slab, under its walls and the rooms they close, seen in 3D and cut in sections; a slab drawn on the level takes its place where it lies (a terrace, a balcony, another material).
- A room open to the sky leaves no slab over it on the level above, the level's own or one drawn: a courtyard is open all the way up.

### Improved
- While a slab or a polyline is drawn, its next corner lines up with its first corner (and its latest ones) as soon as the pointer comes upright or level with it, so a rectangle closes square without Shift.
- The length of a temporary dimension can be dragged with Alt, as any number field can: the object moves a millimetre per pixel (ten with Shift) as you drag, in one step to undo.
- A problem put right no longer vanishes from the Problems panel: it turns green, then folds away and those under it slide up. One ignored folds away too.
- The 2D / 3D switch shows the level you are on alone in 3D: the levels above and below are hidden until Display options › Visibility of other levels shows them. A building whose 3D was left showing the levels under the one shown opens this way too.
- The wall tool's help in Properties is one short line, and its saved settings are called Presets, with a plain explanation, instead of "Saved".
- Send to page is one window for everything, views included (right-click, Edit menu, Ctrl+Shift+M): choose the page, each shown with its picture, and tick Keep the original to copy rather than move. The views' Move to page is gone.
- Visibility of other levels has Show all and Hide all over its levels, in 2D and in 3D, under the title Levels shown.
- Values worked out rather than typed (an area, a perimeter, a level's total height) are written as text after "=", no longer in a box like a field, and an area and a perimeter have a section of their own, Measurements, last in Properties.
- A slab's thickness, a room's ceiling height and a wall's height follow their level until given a value of their own: the value they take is shown with "(auto)" after it, and resting on it says what they follow and goes to the level to change it. A value of their own is marked by ↺ after it, which makes them follow again.
- Every tooltip is now the app's own, one look for all of them, in place of the browser's.
- A room's Floor section is now Finishes: its floor's material, then what is over it, Under the slab, a False ceiling with its height (its level's unless given one), or Open to the sky.
- A slab's height over the floor is called Z, as a placed object's is, in Properties and in the slab tool's bar, so it is not taken for its thickness.
- Trim works on curves, splines, circles, ellipses and arcs, and cuts lines and other shapes where a curve, circle or arc crosses them (Trim, X); a circle crossed twice keeps the part not clicked, as an arc.
- Extend carries a line on up to a curve, a circle or an arc in its way.

### Fixed
- A new level is named by the storey it stands on: one added over Level 0 under Levels 1 and 2 is Level 1, and those over it become Levels 2 and 3, instead of taking the first free number wherever it went. Levels you named yourself keep their names.
- A socket, a switch or a wall light goes on the free end of a wall, as on a pier drawn the short way, where it jumped to one side or the other; it follows that end when the wall is changed.
- Objects moved to another page are the same objects: their tags, the links between them and the tables listing them still find them.
- A plan view copied keeps the notes and dimensions written in it.
- Going up or down a level in 3D no longer shows the building jump for a moment before it settles.
- The arrow of the lists for a wall's ends, in Properties, was drawn much larger than the others.
- Split cuts a curve at the point clicked on it, not on the line between its points.

## 2.22.0 — 2026-12-16

### New
- Openings and slots through walls, ceilings and floors, as DIN 1356-1 draws them: the Opening tool, in the list of the Wall button, places a ceiling or floor opening, a ceiling or floor slot, a floor pit or channel, a foundation opening, a wall opening or a wall slot, each with its code, its number and its size written beside it; openings cut the ceiling, the floor or the wall in 3D.
- A table of quantities, Openings, lists them by number with their type, sizes, underside height and level.
- File › Check the drawing opens the Problems panel: what looks wrong in the drawing, plan by plan (a room whose walls do not close, two walls drawn over each other, a door in no wall or past the end of its wall, a socket beside a wall but not on it…), checked again as you draw. A click on one goes to it and selects it; the eye at its end ignores it when it is meant, kept in the drawing so that the assistant does not bring it up either, and the problems ignored wait folded at the end of the list to be heeded again. The assistant has always been told the same.
- A height that looks typed in the wrong unit is caught: a wall many storeys high (280 m for 2.80 m), an object far above its floor (a socket at 160 m for 1.60 m). The menu bar says so whatever is open, and a click there opens the Problems panel. Such a height made the 3D's "See it all" frame the building from very far off.

### Improved
- Each page is shown where you left it: going back to a page brings back the place and zoom it was looked at, and a page not seen yet opens with all it holds in view. The levels of a building share one view, so going up or down a floor stays over the same spot.
- A group selected shows where it is and how large in Properties: X and Y of its top left corner, W and H. Type an X or a Y to move everything in it there, or a W or an H to stretch it. Several objects selected together show their X and Y too.
- An elevation or a section of a building shows the level it is on alone, as a 3D view does, so that a floor's plan moved with its elevations leaves them as they were. Its Visibility of other levels shows the others: added, it shows the whole building, and each level's eye in it hides that level or shows it again. Elevations already drawn on a building show their own level only until it is added.

### Fixed
- Send to page is offered again on a page that has levels: its entry was missing from the right-click menu, the Edit menu and Ctrl+Shift+M while a level was shown.
- A click on the distance from a selected object to a wall opens that distance, over where it is written, and typing a length moves the object from that wall; it could open another one, across the room.
- An elevation no longer swaps which of two things as far away is drawn over the other when the plan is moved.

## 2.21.0 — 2026-12-15

### New
- Levels: a page can hold the storeys of a building, listed under it in the Pages panel, where they fold under the building with an arrow. Each has its height floor to floor, typed in Properties while nothing is selected; a level made taller raises those above it, and its walls stand as high unless they have a height of their own. A wall with no height of its own shows the height it stands at, faint in its Height field.
- The button beside Add a page in the Pages panel adds a level on top of the page shown, with copies of the walls of the level under it to draw the floor from; the first one makes the page a building. A page's or a level's "···" menu adds a level above or below (a basement, a crawl space), duplicates it or deletes it; Add an empty level is in the command palette, and Page Up and Page Down go from one level to the next. A click on a building goes to its lowest level.
- The Pages panel says what each page is: a picture beside its name, a sheet, a building once it has levels, a floor for a level, which a click changes (a house, a garden, a kitchen, a mood board…). Pages and levels are dragged there: a page dropped among the levels of a building becomes one of its floors, a level dropped among the pages a page of its own, and levels are put in another order.
- A 2D / 3D switch at the top right of the drawing (F3) shows the plan in 3D in its place, with the levels under the one you are on. It is moved from a bar at its foot: drag to turn round what is under the pointer or to move it, the wheel goes towards what is under the pointer and stops short of it, and the bar zooms and shows it all again. A click selects what it shows. The pin in its bar keeps the view on the plan as a 3D view, to print. The first time a page is seen in 3D a progress bar shows how far it has got; switching back after that is immediate. A plan with nothing that stands up says so, with a button to draw walls.
- Display options, a button beside the 2D / 3D switch, sets how the mode in use shows the drawing. On the plan: the grid, the temporary dimensions, snapping, and Visibility of other levels, each level drawn faint or not, with how opaque they are and what they show (walls, doors and windows, floors and stairs, furniture, texts and dimensions, lines and shapes). By default the level below is drawn faint, showing what one traces over, and snapped to (Other levels drawn faint, in snapping). In 3D: Visibility of the current level (what it shows, its ceilings and roofs, its plan laid on its floor) and of the other levels, each solid, seen through as an X-ray, or not shown, and how far apart the levels are spread. All this follows the level shown and is kept with the page. The zoom bar at the bottom right is gone: the wheel, the keys and the View menu zoom.
- A 3D view on the plan has the same settings as two modifiers in its Properties, Visibility of the current level and Visibility of other levels, each set and switched off alone; it shows the level it stands on alone until others are chosen, so adding a level later changes no view already drawn. Elevations, sections and tables of quantities show the whole building, and Visibility of levels hides some in an elevation or a section.
- Walk through the building: click the stickman at the end of the 3D's bar (or a 3D view's) and click again on a floor to put it down there, or drag it there; a double-click walks from where the view stands. Look round with the mouse, no click needed (at a side of the view it keeps turning, faster near the edge), walk with W A S D (Z Q S D on a French keyboard) or the arrows, Shift to go faster, and roll the wheel for a longer or wider lens. Walls stop you, doors let you through, and how high your eyes are is set in the walking bar. Esc puts the view back where it was; the pin keeps where you walked to.
- Send to page (Ctrl+Shift+M, in the Edit menu and the right-click menu): what is selected is moved or copied to another page, a level of one, or a new page, at the same place there, in one step that one Undo takes back.
- A 3D view's camera can be hidden from the plan, its view staying where it is: the eye on the Camera row under the view in the Structure panel hides it or shows it again.
- New objects: a freezer, upright or a chest, and one under the worktop; a sideboard; a television, on the wall or on its foot; a speaker; and an intercom, the unit inside with or without video, or a video doorbell at the door. Each is drawn on the plan, in elevations and in 3D.
- Drawings with levels are saved in format 17: older versions refuse to open them, with a message saying so.
- Lights show in 3D, in the 3D of the plan and in 3D views. Ceiling lights, pendants, recessed spotlights and light strips hang from the ceiling (or sit at the height above the floor they are given, a strip under a wall cabinet), and wall lights stand on their wall; what gives light glows, with a soft halo round it and no outline over it, so that a thin light strip reads even from afar. With the light of a view set to Evening, lamps on or to Night, the daylight dims and each light lights the room from under it: a spot in its cone (its Beam angle, new in its Properties), the others in a wide soft pool, the nearest casting shade. A pendant now has a Drop, how far below the ceiling its shade hangs.
- A tumble dryer, in the object library beside the washing machine: as large as one, its large door bulging out of its front, its control panel with the drawer of its water tank, and the hatch of its condenser at its foot, in plan, in elevations and in 3D. Stacked on a washing machine, give it a height above the floor.
- The PDF export prints in colour, in greys, or with black lines and grey fills, and several sheets can be exported as one PDF each, saved together in a .zip.
- An exported PDF has a bookmark for each sheet, the project as its title, and the drawing's layers as layers a PDF reader can switch off.
- Sheets can be exported as SVG or PNG pictures, each at the size of its paper (PNG at 150 or 300 dpi), several together in a .zip.

### Improved
- Preferences › AI gives the command to connect Codex, as well as Claude Code.
- The object library finds an object by other words than its name, in your language and in English: "tv" finds the television, "doorbell" or "sonnette" the intercom, "fridge" the refrigerator, "couch" the sofa. The Components panel finds the drawing's objects by the same words.
- An object or a component taken from the library follows the pointer by its middle as it is placed, not by its corner or its end.
- In a 3D view gone into, turning and moving keep their pace close up: a drag turns round what is under the pointer, which stays where it is, a near wall follows the pointer when moved, and the wheel goes towards what is under the pointer rather than through a wall. The 3D follows a value of Properties as it is scrubbed with Alt (a door swings, a stair grows) rather than when the button is let go.
- A light strip's ends move anywhere, each alone, as a wall's do: the strip turns to lie between them.
- Leaving a drawing with unsaved changes is asked in the app's own window (Save, Don't save, Cancel), before a new drawing, before opening another and, in the desktop app, before closing the window.
- Every window closes on Escape wherever the focus is, and while one is open no shortcut acts on the drawing. Their titles are no longer bold.
- Every icon of the app is drawn with the same, lighter line, and no focus ring comes round buttons any more.
- The modifiers in Properties fold under their names, one open at a time, and are put in another order by dragging one by its name, as in Structure.
- Dragging a row in Pages, Structure or a list of Properties, the gap between two rows is one place with one line; dropped just under an open group's row, an object goes into the group.
- The mark of a row of tabs (and of Yes / No choices) slides to the one you choose.
- The corner sofa is drawn in 3D as it is: its backs, its arms and a cushion for each seat and each back, where it was one block.
- Bathrooms look like bathrooms in 3D, where their fixtures were blocks. A washbasin is a counter with its bowls hollowed out of it and its taps, the bowls hanging under it, or set in its vanity unit, hung or on its feet. A bathtub is hollow inside its rim, its mixer on the wall; a shower tray has its rim, its floor set lower and its drain. A toilet has its foot, its bowl, its seat and lid, and its cistern with its button; a wall-hung toilet hangs off the floor, its lid raised, the flush plate on the wall over it. A shower's fittings show as their elevations draw them: its mixer, and its column with its overhead shower, its slide rail or its fixed head.
- Beds in 3D have their legs, frame, mattress, duvet, pillows and headboard, and a banquette its base, seat cushions and back cushions or panel, and its end panels, where each was one block.
- Smoke detectors, extractor fans and motion detectors show in 3D, on the ceiling (or at the height above the floor they are given), where they were left out.
- Fireplaces show in 3D as they are, a cassette behind glass in its dark frame or an open hearth with its splayed firebox, hearth slab, mantel shelf and narrower hood, where each was one block.
- An exported SVG opens at a size on paper in Illustrator or Inkscape, at the scale of the page's sheets, its lines as wide as they print.
- DXF exports carry each object's colour and line weight, by layer where they are the layer's; they are written as AutoCAD 2004 DXF rather than R12.
- The Export window keeps one size from step to step and scrolls only its content, the steps and buttons staying in place; the format chosen is ticked, and Next goes on with it.
- Choosing PDF shows the sheets at once, even with many: each is drawn small as soon as it is ready, and the Quality step opens finished.

### Fixed
- On macOS, connecting Claude Code or Codex to the open drawing no longer crashes: Preferences › AI gives a command that runs the server through Node.js 22 or later instead of the app itself.
- Fill area no longer freezes the app on large drawings, such as plans imported from DXF: moving the pointer stays smooth, and a click finds the area in a second or two.
- Dragging something in a panel no longer brings up the scrollbar of another panel for a moment.
- In a narrow Properties panel, a row of pictures turned into a dropdown (the ends of a wall, a line's ends and dashes) shows the name of what is chosen beside its picture.
- A unit at the end of a pair of values (Position, Size) no longer sticks out of its box.
- A saved 3D view is regenerated when drawing settings or extensions change, and letting go of a live renderer keeps its latest image rather than reverting to an old saved one.
- Lines in 3D views are thinner and smoother when supersampled.
- The dotted line from a switch to what it controls reaches the switch's circle however the switch is turned. Turned at some angles, it stopped short in the empty corner beside the switch's lever; and it now meets the edge of each symbol exactly, where it could stop a few centimetres short.

## 2.20.0 — 2026-12-10

### New
- The line of view of an elevation or a section turns about its middle: selected, it has a knob below its marker, on the side it is seen from, dragged round by whole degrees, by steps of 15° with Shift, freely with Alt; and its Properties show its Rotation, which may be typed. An elevation turned off its wall becomes a section along its new line.

### Improved
- Exporting goes a step at a time. First the format; then what goes in it: for a PDF, every sheet of the drawing drawn small, as it will print, to tick; for a picture or a DXF, the page or the selection drawn as it comes out, beside its options. Then, for a PDF, the file itself, shown large a sheet at a time, beside the quality of its pictures: Best, High, Medium or Low, each with the size of the file it makes, so a PDF can be made lighter to send. Lines and texts stay sharp at every quality: only the pictures on the sheets (views of 3D viewpoints, photos, scans) are given fewer pixels, as JPEGs. The quality chosen is kept for the next export.
- PDFs are much lighter: what they hold is compressed, as every PDF reader expects, and a picture that lies off a sheet no longer goes in its file. A sheet of plans alone comes out several times smaller, one with a 3D view often ten times smaller, before its quality is lowered. The PDFs the command line makes are compressed too.
- A run of walls brought back near where it started closes there, on the first point clicked, whether the walls are drawn by their middle or by a face. It could snap instead to a corner of the first wall's faces, or to a line carried on past it, and leave the room not quite closed. Alt still lets the pointer go where it is.

### Fixed
- In sections and elevations, a flight of stairs seen from the side shows its steps even when a higher flight stands behind it (the first flight of a U-shaped stair), not only the edges of its treads.
- In sections and elevations, the two flights of a U-shaped stair seen from in front are drawn apart, each with its side along the gap between them, and a flight standing free shows its side.

## 2.19.0 — 2026-12-09

### New
- Plan views: part of the plan drawn again elsewhere, larger or smaller, as an enlarged plan of the kitchen beside the whole plan, or the plan of another page on a sheet. With the Plan view tool (beside Elevation and Viewpoint), drag round the part of the plan to show: the view is put beside it, and is moved by its name, sized by its corners, and set in its Properties (its scale on the sheet, the part of the plan it shows). That part is outlined on the plan, and changed there as an elevation's line is: dragged by its outline, the view shows another part of the plan; by its corners and sides, more or less of it. It is drawn from the plan each time, so it changes with it. A double-click goes into it, onto the plan itself, where and as large as the view showed it, the rest faded: what is there is changed as on the plan, and the grips on its sides show more or less of it. Esc comes back out. A text, a note or a dimension made while in it belongs to the view: it shows on the view and not on the plan. A plan view can be laid out in a mosaic with elevations and 3D views. A drawing with a plan view is saved as version 16 of the format, which versions before this one do not open.
- Each view shows the layers its own way: Layers, under Modifiers in the Properties of an elevation, a section, a 3D view or a plan view, lists the drawing's layers, each shown as on the plan until its eye is changed there, to show in the view a layer the plan hides (the furniture in 3D) or leave out one it shows. Only what differs from the plan is kept.
- The handle of a kitchen unit's door is set near its top, in the middle or near its bottom (Handle, under the section picked, as its Hinge is), door by door: each door of a tall unit or of a base unit's sections, and the door of a fridge or a freezer, has its own. The button beside Handle and beside Hinge gives the same to every door of the unit at once.
- The handles of kitchen units are chosen in their Properties: Handles, a bar, a knob or none. On a base unit or a tall unit, section by section (under the section picked, the height of a door's handle on a line under its kind, both under one name), for its door, its drawer or the panel of its dishwasher, so a unit can have knobs on its drawers and bars on its doors; the button beside it gives the same to every section at once. On a wall cabinet, for all its doors. An oven keeps its own. A wall cabinet of one door has a Hinge too, its handle low on the other side; a tall unit's door of one leaf, and the door of its fridge or freezer, are hinged as their section says (the Hinge of a section was not followed).

### Improved
- In an elevation, the arrow keys move what is picked as the view shows it: up and down raise or lower it on its wall (a socket, a wall cabinet, a window by its sill), left and right slide it along. They moved it back and forth on the plan, which the view does not show.
- Dragging a picture or a view over a mosaic, or out of one, moves nothing in it until it is let go: the cells it would take are outlined, as they would then be, a row more when it needs one, and the place it would go is lit. The mosaic no longer laid itself out again at every movement of the pointer, its pieces jumping in size and place.
- An elevation, a section or a plan view in a mosaic is as large as its cell holds, filling it one way, as a 3D view fills its own: it was made smaller, to a round scale, and could leave a quarter of its cell empty. A view dragged out of a mosaic lands on the grid.
- Elevations, sections and 3D views are all worked in the same way. A click selects the view, a drag moves it and its corners size it; nothing it shows is picked or turned by mistake. A double-click goes into it, as into a group: in an elevation, what it shows is moved and changed there (sockets, units, doors, the tops and ends of walls), its dimensions and notes are drawn, and the grips on its sides show more or less of the plan; in a 3D view, a click selects what it shows and a drag looks around. Either way the rest of the drawing is faded around it, as around a group gone into, and its name is shown at its top left. Esc comes back out. A double-click on something an elevation shows goes in with it selected; once the view is selected, a single click in it is enough to go in, what was clicked selected there (a drag still moves the view). This goes for plan views too.
- Kitchen units side by side have one worktop: in elevations and in 3D there is no line where their worktops meet, only at the ends of the run and where one is higher than the next. A worktop on its own between units joins them the same way. The sides of the units are drawn up to the worktop.
- A tall unit made of sections is made higher or lower by the top of its box in an elevation, or its H in Properties: its top section takes the difference.
- Units back to back, as an island, are one block seen from its end, in an elevation and in 3D: one worktop, and no line where their backs meet. In 3D, the top of a unit shows only what is on it: no longer the line of its fronts under the worktop or a dishwasher's racks, nor the cross a tall unit or a wall cabinet has on the plan.
- Lining up the fronts of units in an elevation: the gap between two fronts is one line to line up with, where the sections meet, rather than two lines 3 mm apart, so that the doors of tall units side by side are made exactly as high. The top of a unit is no longer offered twice either.
- Dragging in an elevation lines up only with what is on screen, as on the plan: zoomed in on a tall unit, its oven no longer jumps to the level of something scrolled out of sight.
- The messages the editor shows for a few seconds (a plan imported, a layer shown again) appear in the top right corner, where a new answer to a report is told of, and no longer under the bar of the tool in use, which hid them. A cross lets one go at once.
- Large plans are quicker to work on, dragging above all: on a plan of four thousand objects sent with a report, a step of dragging a wall takes a third of the time it took, and of dragging a piece of furniture a quarter. Zoomed in, a drag works out the order of only what is in view and around it, not of the whole plan. A pattern hidden by giving its lines a colour of no opacity is no longer laid line by line out of sight: that plan's concrete walls drew some 180,000 such lines, four in five of all it drew, which an export to DXF wrote out as white lines. The outlines of the walls and the places of the doors and windows are worked out again only near what changed, and finding the room a point is in no longer tries every room of the plan in turn.

### Fixed
- On macOS the menus are in the system's menu bar at the top of the screen, as in every Mac app, with Preferences, About and Quit in the menu named OpenCalque, and a Window and a Help menu; the window's own bar keeps the drawing's name. Undo, Cut, Copy, Paste and Select all, from the Edit menu or their keys, act on the text of a field being typed in.
- The name of an elevation or a section shows again above its top left corner when a line, an arrow or a sheet of paper lies over the view: only a filled shape over the name itself hides it now. A 3D view under the pointer is outlined in blue, as an elevation is, and shows the handles that size it only once selected.
- The dimensions and notes drawn on an elevation stay on what they measure when the view is made to show more or less on its left side: they slid along with its start.
- Drawing while the layer new objects go on is hidden shows it again, with a message saying so: what was drawn there could not be seen, not even while it was being drawn. One undo takes back what was drawn and hides the layer again.
- In 3D, the lines drawn on kitchen units are as thick on a unit as on the one beside or behind it, whatever their sizes: a unit made shallower (34 cm deep beside one of 60) drew the underside of its worktop thinner.
- A 3D view just dropped in a mosaic, or moved anywhere by its picture or its name, is moved again by the next drag instead of turning its camera. Taking views in and out of a mosaic one after the other no longer turned them by mistake.

## 2.18.0 — 2026-12-08

### New
- Mosaics, boards that lay out pictures and views: draw one with the Mosaic tool, among the shapes beside Paper, then drop pictures on it, or drag onto it a picture, a 3D view, an elevation or a section; each goes in the place under the pointer, any empty one or, swapping with it, another's, and leaves when dragged off. It lays them out in cells, so many columns and rows, more rows when they need them, with a gap and a margin set in its Properties; each covers as many columns and rows as it says there, a picture filling its cell, cropped to it, or shown whole, a 3D view taking the shape of its cell, an elevation or a section drawn whole in it at a round scale (1:50, 1:20). Auto gives each the cells that suit its shape and fills the places left empty; click once to pick the mosaic and again to pick one of them, then drag it to another cell, or out, whole again; a picture selected shows the rest of itself faded around its cell, to drag by a corner to show less of it (with Alt, about its middle), or by that faded part to choose what shows; the + and − on its sides make its cell larger or smaller on that side. An elevation, a section or a 3D view goes in when dragged by its name or its picture, and is drawn again to fit when the mosaic is resized. Object › Make a mosaic of the pictures and views selected makes one of those already drawn; Ungroup takes them out of it. A drawing with a mosaic, or a picture cropped, is saved as version 15 of the format, which versions before this one do not open.
- A double door can have unequal leaves, as a leaf and a half: Split in its Properties sets the main leaf's share of the width, and Hinge which side it is on.

### Improved
- A dimension is made longer or shorter by its extension line: on the selected dimension, drag the line at one of its ends (not the point on it) and that end goes along what is measured, the dimension keeping its direction and its line where it was; it stops at the foot of a point the pointer comes near. The point at the end still moves it anywhere.
- Kitchen units line up with one another first: a hood or a wall cabinet dragged over base units lines its sides or its middle up with theirs (a hood centred over the hob), and, over units set a few centimetres off the wall, carries on their back. It stays on the wall there, following it and shown in its elevations: units of the kitchen may stand up to 5 cm out of the face.
- Dragging past a line that something lines up with no longer holds it there: while you move, only what is ahead pulls, so it goes on to the next line; stop a moment just past one and it settles on it. Against the unit beside it, it still stops.
- A snap you fight while dragging lets go of what you drag: pull off one that held a moment and stay just beside it, or go back and forth over it twice, and it is not offered again until you let go, the next taking its place (the line of the units under a hood, then the face of the wall, then nothing). Passing over one on the way, or moving the other way, does not count. Something dragged against a wall comes off it as soon as it is pulled a little out of it, rather than staying on it within 40 pixels.

## 2.17.0 — 2026-12-07

### New
- Curved room dividers: choose Curved in the bar of the Room divider tool, then click the points the divider curves through, from wall to wall; the rooms on either side follow the curve, and its points are dragged to reshape it.

### Fixed
- The panels on the left and the right keep their width when the window grows, the drawing taking the room: opened in a narrow window, or in a browser pane while it was still opening, the editor left them two or three times as wide once it had grown, and remembered them so. A layout already remembered that way is put back with View › Reset the panel layout.
- A room divider dragged past a room's name leaves the room on its own side: the room went to the other side and a new room was added where it had been.

## 2.16.0 — 2026-12-07

### New
- Columns: the Column tool, in the list of the Wall button beside Lintel (or Column, under Architecture in the object library), puts down a column at each click, rectangular or round (Shape, in its Properties), of a Width and a Depth or a Diameter, and a Height to its top. It is made of a material as a wall is, chosen under Appearance in its Properties, with the eyedropper or by dragging one from the Materials panel, and a new one is of the material the wall tool draws walls of: the plan cuts it as it cuts walls, filled in that material's colour and pattern, and draws it as one with the walls of that material it stands in or against. Elevations see it whole, hiding what is behind it, sections cut it in grey where their line goes through it, and 3D views show it as a block or a round shaft.

### Improved
- Ortho is switched on and off with snapping: it is the last line of the list the magnet opens at the bottom right (and of View › Snapping), with an icon of its own, a level and an upright line crossing, and the magnet stays lit while it is on, even with snapping off. Its button of four arrows in the view settings, and View › Ortho, are gone; `F8` still switches it.
- Properties says a line's colour, weight and kind of line on one Stroke row, a swatch of its colour beside a sample of the line and its weight, which opens a small window to set the three in. The stroke and the fill of a shape, and the material of a wall, are under one heading, Appearance; a dimension has a Stroke row under Dimension line and another under Extension lines. A wall's look split line by line gives each of its faces and ends one such row, named after it, which says "no line" when it is left out.
- While a shape is drawn, Line in the bar above the tools is the same Stroke field: besides their colour, the next shapes can be given a weight and a kind of line (dashed, dotted…) before they are drawn. The eyedropper, clicked on nothing selected, takes them too.
- While Ortho holds a wall, a line, a dimension or a move level or upright, the hint bar at the bottom says so, with the key that turns it off (`F8`). Ortho stays on from one session to the next and Alt does not let it go, so a wall that would only go level or upright, with snapping off, was hard to explain.
- Snapping keeps up with the pointer on large plans: it looks only at what is near the pointer, where it went through every object of the page at each movement (on a plan of 6000 objects, from 11 ms a movement to under half a millisecond). It snaps exactly where it did. The performance monitor shows its time as "snap".
- Moving something lines it up only with what is on the same sheet, and the sheet's edges, rather than with everything in view on every sheet; off the sheets, with what is off them too. Lined up across sheets, in the list the magnet opens, takes in the other sheets again. While it moves, only the line of what it lined up with is shown, between the two, rather than a line for everything that happens to share a side.

## 2.15.0 — 2026-12-06

### New
- A stair can be built otherwise than as one solid block, in 3D views, sections and elevations: Structure, in its Properties, makes it a sloping slab under its steps (Slab, as thick as Slab thickness says, level under a landing), treads housed between two stringers along its sides (Stringers), treads on one beam under their middle (Centre stringer), or treads fixed into the wall with nothing under them (Cantilevered), the treads then as thick as Tread thickness says. Nosing makes each tread reach past the riser under it, on every kind of stair. Seen from behind, a slab hides the edges of the treads; cut by a section, each part is cut where the line goes through it. The plan is drawn as before, the edges of the treads where their nosings are, and a stair left Solid with no nosing is drawn as it was.

### Fixed
- A key without Ctrl given to a panel or a window under Keyboard shortcuts (S for Properties, say) is typed into a field again, a name or a search, rather than showing or hiding the panel; Ctrl or Cmd with a key still works there.

## 2.14.0 — 2026-12-06

### New
- Text can be set in the fonts installed on the computer: the list of fonts, in the bar over a text being typed and in Properties, shows them after Sans-serif, Condensed, Serif and Monospace, under On this computer, each written in its own letters, with a box to find one by its name. The desktop app lists them at once; Chrome and Edge ask first, the first time the list is opened; other browsers keep the four. A PDF prints such a text in the standard font nearest to it (sans-serif, serif or monospace), and a computer without the font draws it in its own sans-serif.

### Improved
- A line weight can be any thickness: − and + on either side of a weight go to the pen before or after (as do the arrow keys on it), along the pens of technical drawing, which now go on past 0.7 mm (1, 1.4, 2, 2.8, 4, 5.6, 8 mm and further) and below 0.13 (0.09, 0.06); the list of weights shows the three pens either side of the one chosen, and any other weight from 0.05 to 100 mm is typed under Other, at its foot.

### Fixed
- Arabic and Hebrew print in PDFs as they show on the plan: the letters of Arabic (and of Persian and Urdu) joined in the forms their neighbours ask for, lam and alef as one sign, each line read right to left, with numbers, words in Latin letters and the brackets in it where they belong. They came out as empty boxes. The fonts that print them come with the app, and the web editor downloads them the first time a PDF needs them. Vowel marks are printed over their letter but not placed as finely as on screen.
- A stair that goes down (Goes: Down) is drawn on the plan from the floor it is on: its walking line starts at its top, with the dot, and its arrow points down to its foot, and its steps are numbered from the top. It was drawn as a stair going up, whichever way it went.
- Kitchen units, wall cabinets, a fridge and other objects against a wall go right up against the one beside them when dragged or placed from the library near it, at every zoom: with the grid on, they were rounded to the grid after being put against their neighbour, so that they stopped a little short of it or went a little into it, and one placed from the library took no notice of its neighbours at all. A unit set beside one standing a few centimetres off the wall, or with no wall at all (an island), stands in line with it, its back on the other's back: it was pushed against the wall behind it, or kept a step of the grid off.

## 2.13.0 — 2026-12-04

### New
- A sink, a hob and a dishwasher are base units set up for them, no longer objects of their own: what is on the worktop (nothing, a sink or a hob) and what is under it (doors, drawers, an oven, a dishwasher, sections) are chosen in Properties, so that a unit becomes a sink unit or a hob by a choice, and units side by side, sink and hob among them, are made deeper or narrower together. A sink or a hob is as wide as you say, centred on its unit or to its left or right at the distance you say, a sink narrower than its unit with its rim round it. A sink allows only doors, drawers or nothing under it, a hob no dishwasher. The library and the commands still offer a sink, a hob and a dishwasher ready made. Drawings made before open with their sinks, hobs and dishwashers drawn as they were; once one is saved with such a unit, 2.12 and earlier refuse to open it, saying it was made by a newer version. The glass of a hob is as wide in elevations as on the plan, and a sink's tap is where the plan draws it in a side elevation.
- A wall shelf, in the kitchen objects of the library: a board on its brackets fixed on the wall at eye height (1.50 m to its underside), for jars, spices and utensils, dashed on the plan as what is above the cut is, its brackets under it in elevations and in 3D. Its length, depth, thickness and number of brackets are set in Properties; with none, it is a floating shelf.
- Snapping to circles as CAD programs do: where a line crosses a circle, an ellipse or an arc, or two of them cross, worked out on the curve itself; the quadrant points of a circle (its top, bottom, left and right, the ends of an ellipse's axes); and, while drawing from a point, where a line from it touches a circle (tangent) or meets it square. A circle, an ellipse or a circle inside a component or an object can be snapped onto anywhere along it, and the centre of any circle is snapped to.
- Parallel snapping: rest the pointer on a straight line a moment (a small // marks it), and a line drawn from a point holds parallel to it when it goes near that way, both ways, stopping where it meets another line. Switched off like the other kinds.
- Snapping is in one place, View › Snapping, and the magnet of the view bar opens the same list when pointed at: snap to the grid, snap to objects, and under it each kind of object snap switched on and off on its own, each with an icon of the sign it shows on the canvas. The list stays open to tick several, never rises above the view bar nor covers the tool bar, and goes into two columns when one would. Snap to objects still switches all the kinds at once; ticking one turns it back on. The magnet is lit while anything snaps; Snap to grid and Snap to objects are no longer buttons of their own in the view bar.

### Improved
- A choice in Properties (a base unit's top or fronts, any other) shows at once with a 3D view on the page: the plan was painted whole again when the view's picture came after it, and the view was drawn before the click was shown, so that it took up to a fifth of a second.
- A range hood is made taller or lower in an elevation as other objects are, by its top and its bottom: its top makes its chimney (or its box) taller or shorter, its bottom lowers or raises it with its top staying where it is. A flat one keeps its thickness.
- Four trees in the object library (#76): a tree, a columnar tree (a poplar, a cypress), a conifer and a shrub, with no trunk, so that a small or a large tree, a wide one, a narrow one or a bush is drawn as it should be on the plan, in elevations and in 3D. They look like trees: a round one is a trunk flared at its foot, forking into limbs that hold a crown of clumps, a fir is tiers of branches, a poplar a flame, a shrub a cluster of clumps on the ground. The crown is as wide in elevations and in 3D as the plan draws it, where it was narrower, and a tree seen from behind in an elevation is a tree, not a rectangle. Trees already drawn stay as they were.
- What is copied where an elevation draws it is pasted in that elevation, along the same wall and at the same height: where the pointer is in the view (or where the right-click menu was opened), by whole steps of the grid; with the pointer still on what was copied, right beside it, on its right as the view draws it, and the next paste beside that one, so that pasting a unit again and again makes a run of units. It was pasted on the plan only, in the middle of the screen.
- Base units are made of sections as tall units are: add a drawer, an oven, a microwave, a dishwasher, a door, an open niche or a filler from the plinth up to the worktop, and drag the lines between them in an elevation (under a sink, doors, drawers and a filler only). They start from what Fronts says; choosing one there again goes back to it.
- The Properties of kitchen units are simpler to read. A base unit's are in two parts: Top, a picture for each choice of the unit seen from above (no worktop, a worktop, a sink, a hob), and set in under that what goes with the choice (how wide the sink or the hob is, its basins, its draining board pictured on either side or none, where it is along the unit); and Fronts, each choice pictured as the unit would look with it (a tall unit's Contents too). Its sections are a picture of the unit, from the plinth up, each block as high as the section: drag one by its grip to another place, take it out by its bin, or click it to change what it is, its height, a door's leaves and hinge; Add on top, over the picture on its right, puts one on top. A section left with no height shares what the others leave (shown as auto), so that three drawers stay alike when the unit is made higher; an oven, a microwave, a dishwasher, a fridge or a freezer of a height of its own is moved whole when the line beside it is dragged in an elevation, the next section past it made higher or lower, so that an oven goes up without being made taller. A filler is added from the same list as the others.

### Fixed
- A tree, a car or any object standing in the garden is shown in a 3D view taken from inside the building however far out it stands (#76): one more than a metre from the walls was left out, so that a tree made narrower seemed to vanish. What stands nearer another plan drawn on the same page still goes with that plan.
- In 3D views, a splashback and a gas boiler are as high as their Height says: they were raised as plates 8 cm high.
- A whole circle or ellipse could not be snapped onto, nor where something crossed it, only to its centre; and where a line crossed an arc was taken on the short straight lines it is drawn with, up to half a millimetre inside a circle of a metre.

## 2.12.1 — 2026-12-03

### Improved
- Trees look like trees in 3D views: their crown is round, widest at its middle and narrowing to its top and to the trunk it sits on, as elevations draw it, where it was a cylinder.

### Fixed
- In a 3D view, a tree, a car or any object standing a little way out from the building is shown whole: one partly more than a metre from the walls lost what was further out, so that a tree whose crown came near the house floated in the air without its trunk.

## 2.12.0 — 2026-12-03

### New
- Fill area (`Shift+G`, with the shapes in the toolbar) fills or hatches the area that lines, shapes, walls and objects close round a click, as CAD programs hatch by a point picked inside: to hatch the walls of an elevation drawn in lines, a terrace, the cut of a section. The area is shown under the pointer, with how large it is, before the click; lines that nearly meet close it, and what stands inside it (a window in a wall, a table in a room) is left out. It takes the fill and pattern chosen in the bar above the tools, or a hatch of lines when none is chosen, and is a shape of its own, with no outline, to change or delete as any other.
- Dimensions written as German plans write them (DIN 1356-1): DIN 1356 (2,01⁵ and 36⁵), under Unit in the Text of a dimension, of a dimension style or of the automatic dimensions of a view, writes lengths in metres from 1 m and in centimetres below, the millimetres raised after them when there are any (2,01⁵ for 2015 mm, 36⁵ for 365 mm, 24 for 240 mm), with a comma unless the drawing says otherwise. With Opening height, a door is dimensioned 88⁵ over 2,13⁵. The raised digits are printed in PDFs and written in SVG and DXF exports. A drawing with such a dimension or dimension style is saved in a new version of the format, which 2.11 refuses to open, saying so.

### Improved
- Stairs in sections and elevations are solid, as they are in 3D: they hide what is behind them instead of showing it through, and where the line of a section goes through a stair, it is cut there, in grey from the floor up to each tread, as a wall cut is, with what is in front of the line left out. Moving the line along a stair now shows it cut at that place, a spiral stair round its column.
- How far the mouse wheel zooms can be set: Wheel speed, under Mouse and trackpad in Preferences › Keyboard shortcuts, makes a turn of the wheel go slower, faster or much faster than it does by default (Normal), Shift with the wheel moving the view as much further. A trackpad follows the fingers as before.

## 2.11.0 — 2026-12-02

### New
- Stairs can be numbered and cut on the plan, as floor plans draw them: Number the steps, in a stair's properties, writes 1, 2, 3… on its treads from the foot up (a landing is not counted); Break line after step draws the zig-zag break line across the flight after that tread, the treads beyond it dashed, as what is above the cut is (0 leaves it off). On an L-shaped or U-shaped stair, the break line stays in the first flight, everything after it dashed.
- A room can write how long and wide it is under its name: Length × width, under Shown under the name in its properties, writes the sides of its floor ("3.60 × 4.20 m", or in feet as the drawing's units say), the side across the page first, and follows the walls as the area does. A room that is not a rectangle is measured by the smallest rectangle round its floor.
- Trees and cars in the object library, in a new Outdoor section: a tree seen from above, its crown in rounded lobes round its trunk, of any diameter and height, standing in elevations, 3D views and the sun's shade; and a car seen from above, its front to the right, made longer or wider by its sides, drawn from the side and from the front in elevations and raised in 3D.
- A level marker for plans (Level marker, plan, under Annotation in the object library): a circle quartered, two of its quarters black, with the level written beside it (+0.00 unless set), as plans mark the height of a floor; the Level marker already there is the one for elevations and sections.
- The Dimension tool's bar offers a third way to draw dimensions, In line, beside Single and Chain: after the first dimension, a click for each next point, every dimension measured along the first and placed on its line, as a string of dimensions is drawn in most CAD programs; Shift or Ortho holds the first level or upright. Chain still lets each dimension take its own end and line, to turn corners.
- Two more examples to start from, beside the furnished flat: a house of three bedrooms in its garden, with its trees, its car and its levels, and an office floor with an open space of eight desks, two offices and a meeting room, each on its sheet. Start with an example, on the welcome window, lists the three.

### Fixed
- Every stair shows in sections, elevations and 3D views: the L-shaped, U-shaped and spiral stairs were missing from 3D views, and no stair was drawn in sections or elevations. Each is raised step by step up to the floor above in 3D, through an opening in the ceiling; a section or an elevation draws it from the side by its steps, from in front by the edge of each tread. The L-shaped, U-shaped and spiral stairs now have a Height (how high they climb, 2.70 m unless set) and Goes (Up, or Down to the floor below), as the straight stair had.

## 2.10.0 — 2026-12-02

### New
- A towel radiator (sèche-serviettes) under Heating in the object library, hung on the wall by its back, its height above the floor that of its underside: two uprights with rungs between them, in groups with a gap between them for towels, filling its height. Fed with hot water, its valves under it, or electric, its control box at the bottom, which a thermostat can control. Its sides make it wider or deeper; it is drawn in elevations and in 3D, and made higher by dragging its top in an elevation.
- The indoor unit of an air conditioner (or of an air-to-air heat pump) under Heating in the object library, hung high on the wall by its back, its height above the floor that of its underside (2 m to begin with). It is drawn dashed on the plan, as what is above the cut is, with an arrow for the air it blows into the room; in elevations, its casing with the flap along the bottom, and in 3D. Its sides make it wider or deeper, and dragging its top in an elevation makes it higher.

### Improved
- Each elevation has its own mark on the plan, in the middle of its line of view, pointing at the wall it looks at, with its number: the elevations of a room no longer share one under the room's name, which moved when the name was moved. Drag the line to move the mark; Marker on the plan, under Line of view in its properties, leaves it off. Double-click a mark to go to its elevation.
- Room names are dragged freely: they no longer snap to the grid or line up with what is around them.
- A sun's Shade length can be set from 0% (the sun overhead, no shade on the ground) to 400%; it stopped at 25%. A drawing with a shade shorter than 25% is saved in a new version of the format, which earlier versions of the app refuse to open, saying so.
- Moving things stays smooth on large plans, and on plans with a sun (#66): dragging an object, a wall, a dimension or everything at once, or using the Move tool, no longer works out the sun's shade again at every movement, which took half a second each time on a plan of a thousand objects. The shade now follows what you drag and the hour you turn the sun to, at every step, as smoothly as a wall: on the screen it is painted from the shadow of each thing (prints and exports draw the same shade as before). The tables of quantities stay as they were while you drag, and are counted once when you let go. Moving many things at once (a floor in a group, or the whole plan) stays fluid: while more than twenty things move, the sun leaves out its shade and new rooms are looked for when you let go, and what moves is drawn exactly once you do. Moving doors, windows and furniture on a large plan with many dimensions is also much quicker. Moving one thing now redraws only what stands near it, instead of every wall, room and object of the plan, and finding where new rooms go while a wall is dragged is several times quicker.
- The Tag tool takes the door or window clicked, even inside a group, its name shown beside the pointer before the click; its tag then follows the pointer, a line back to it, until a second click puts it down (Esc lets it go). Under Tag in a tag's properties, Unit and Decimals write the sizes without their unit (0,90, 90, 900…), and Show unit writes it after each (0,90 m). A tag is listed in the Structure panel by what it is the tag of (Tag D01), with the Tag tool's icon, and Change how tags look, in its properties, opens the component Tag to change them all.
- Sockets look like sockets in 3D: a square plate on the wall with a round well sunk in it, its two holes and its earth pin, side by side or stacked as set. Before, the plan symbol, a half disc, stood out of the wall. The 32 A, TV and network sockets have their plates too. Objects written as data can now make such round faces: slices whose sides lean (`upper`), each with its own height from the repeat.
- The Lintel tool's icon is the section of a steel beam, an I, and the lintel is no longer offered in the object library nor as Place: Lintel in the command list: the Lintel tool, beside Wall, is where it is drawn.

### Fixed
- The width and height of a selection holding a sun, in Properties, no longer take in the sun's shade.
- After a group of walls was put above or below the rest (in Structure), a wall beside it could stay drawn as it was before, where walls of different materials meet, until something else changed it.
- Turning an object by its knob with Shift held stops at 0°, 15°, 30°… of the angle it ends at: it went by steps of 15° from where it stood, so an object at 6° could not be stood straight again.

## 2.9.0 — 2026-12-01

### New
- Roofs: Object › Roof over the walls (also in the right-click menu) puts a roof over the selected walls, or every wall of the plan with nothing selected, its ridge along the longer side and its eaves at the top of the walls. Its shape (flat, shed, gable or hip), pitch, overhang and thickness are in its properties; it is resized by its sides and turned like any object, and an L-shaped house takes two. It is drawn dashed and see-through on the plan, over the walls in elevations and sections seen from outside, and in 3D views; the sun casts its shade, and its overhang keeps the sun off the floor behind the windows under it. Earlier versions of the app show a roof as an unknown object.
- Tags of doors and windows are objects of their own: put one anywhere on the plan and it follows its door or window when that moves, and goes when it is deleted. The Tag tool (`Y`, with the text tools) puts one beside the door or window clicked, shown before the click, and Object › Number the doors and windows gives one to each it numbers; delete a tag to take it away. Under Arrow in a tag's properties, Show draws an arrow from the tag to its door or window, straight, curved or square, ending in an arrow, an open arrow, a dot or a tick of the size chosen; under Tag, Unit and Decimals set how it writes the sizes (0,90 m, 90 cm, 900 mm…). A door or window of no name of its own is tagged by what it is (Door, Window), in your language. How tags look is a component, Tag, in the Components panel: double-click a tag to change them all, its texts writing {name}, {width}, {height} and {sill} of the object tagged (Insert a field offers them in any component). Drawings with tags are saved in a new version of the format, which 2.8 refuses to open, saying so; a drawing of 2.8 opens with each tag where it was drawn.
- The mark of a door or a window is its name: Number the doors and windows names them D01, W01…, tags write it, and the table of doors and windows groups them by it. The Tag section of their properties is gone; a mark given in 2.8 becomes the name.
- The Copy tool (`Shift+D`, beside Move in the toolbar) copies the selection as Move does with Ctrl held, without holding it: click the point to copy it by, then each click leaves a copy there, until Esc. A length and an angle can be typed, as for Move.
- Enter, or a tap of Space, in the Select tool takes up the last tool used again, as in AutoCAD: a wall, Move, a door, an object of the library. After drawing, a first tap of Space puts the drawing down and goes back to selecting, a second takes the tool up again. Repeat the last tool is in the command list (`Ctrl+K`) too.
- Ortho (`F8`, View › Ortho, or its button in the view settings at the bottom right): while it is on, what is drawn, moved or dragged goes only level or upright, along whichever way the pointer has gone further: a wall, a line, a dimension, an axis of the grid, a selection moved or one of its points dragged. It is a switch, not a key to hold, and stays on from one tool to the next until F8 is pressed again.
- The Structure panel has a "···" among its buttons, where Expand all opens every group (and every view) on the page however deep and Collapse all closes them; and a filter (the funnel beside it, lit while it is on) shows only what is locked, what is hidden, the walls, the doors and windows, the furniture and components, the rooms, the dimensions and texts, or the lines and shapes, found however deep in groups and listed flat, until Show everything brings the whole list back.
- The Eyedropper (`I`) paints as well: with nothing selected, a click takes the look of an object, then each click gives that look to what it lands on (its line, fill, pattern and, between walls or floors, its material), outlining what a click would take or paint, until Esc. With something selected, it gives the look clicked to the selection as before.
- The middle of each straight edge of a selected line of several points or polygon has a grip of its own, a small square lying along it: dragged, the edge moves as it is, both its corners by the same amount, while the edges either side stretch or turn to follow. It snaps as a point does, and Ortho or an arrow key holds it level or upright.
- Radius dimensions (`U`, beside Dimension): click an arc, a circle or the face of a curved wall where the arrow goes, then where its words go: it writes R and the radius, in the unit and with the look and dimension style of the Dimension tool. Its leader is lengthened or shortened by its handle.
- Angle dimensions (`Shift+U`): click two lines, straight walls or sides of a shape, then where the arc goes, inside the angle to measure (or the angle beside it): the arc is drawn there with an arrow at each end and the angle in degrees, and extension lines run out along the lines where the arc lies past them. Its handles move its corner, its two points and the arc.
- Construction lines (`Q`, with the shapes): an endless dashed guide through two points clicked, to draw against: it is snapped to along all of it, moved by its points, offset like a line, and never printed nor exported. A drawing with a radius or angle dimension or a construction line is saved in the format of this version, which 2.8 refuses to open.
- A door or a window in a curved wall follows its curve: its frame, its glass, its sill and its threshold are drawn along the wall's arc, its jambs square across it at the ends of its gap, where it was drawn straight across the curve as a chord.
- A lintel (`B`, sharing the Wall button), drawn as a wall is, by its two ends, over an opening or under the ceiling, often in a false ceiling: of steel (two UPN back to back, an IPN, an IPE, a HEA) or of wood or concrete. It is dashed on the plan, as what is overhead is, with its profile written along it ("2 UPN 200"), at its height above the floor to its underside (2.50 m unless set); either end is dragged anywhere, turning it, and Shift holds it to steps of 15°, drawn or dragged; elevations show its profile from its end (an I, two UPN back to back being one piece) and its flanges from the side, and 3D views its shape.
- A wall is changed in an elevation: once the view (or the wall) is selected, a click inside its face selects it, outlined there as it is on the plan; the top of the wall's face dragged up or down sets its height, by tens of millimetres, and a side dragged moves the wall's end there along the wall, with the walls joined at that corner, by grid steps (Alt: freely). A wall the view cuts or sees from its end, in front of the faces, has its height set by its top too. The pointer says which, and the status bar the height or the length as it goes.
- On a touch screen and with a stylus: two fingers pinch the drawing to zoom it about their middle and move it as they move, letting go of what the first finger had begun; a finger held still opens the menu of a right click, with what is under it selected; the side of the hand holding a stylus is left out of the drawing, and the eraser at the stylus's other end takes away what it is put on. The tools and the menus are larger to the finger, and a double tap or a drag past the edge no longer zooms or reloads the page.
- OpenCalque in a browser can be installed as an app (the browser's Install, or Add to Home screen on a phone or a tablet): it opens in a window of its own, and once opened it opens and draws with no network, from the copy the browser keeps of it; a new version comes with the next start online. The fonts of Chinese, Japanese and Korean for PDFs are kept the first time a PDF needs them.

### Improved
- The Object menu is shorter: the stacking order is in the toolbar's Arrange list, the right-click menu and on [ and ], turning and mirroring are in the toolbar beside the Rotate tool and on their keys (Shift+R, Shift+H…), finishing the editing of a group or a component is Esc or the breadcrumb, and Make into a material is in the command list (Ctrl+K).
- Moving an object (a lintel, a piece of furniture) on a plan with elevations is smoother: only the views it is in are drawn again as it moves, where every view within 8 m of it was, at every movement of the pointer (on a plan of nine rooms and eight views, the drawing is worked out three times faster while dragging).

### Fixed
- In an elevation, a click on what stands in front of a wall (a radiator, a unit) picks it even where nothing of it is drawn, with the wall behind selected: the wall kept being picked again instead.
- In the Structure panel, the icon of a row with no arrow lines up with that of a group, whose arrow opens it: it stood a little to the right.
- A 3D view selected with other things moves with them, wherever the drag starts (in the view, by its name, or elsewhere in the selection): its view goes along and where it stands stays, so it still shows the same. The drag moved where it stood instead, leaving its view behind, and a drag in the view turned it. Its eye, dragged alone on the plan, still moves where it stands, and goes with the walls it looks at when they are moved.
- Making the walls an elevation looks at into a component no longer shifts what the elevation sees.
- The unsaved work of windows that closed unexpectedly is listed in a box of its own height on the welcome window, which scrolls when there are many: a long list made the welcome window taller than the screen.
- A turned object pointed at (a component placed at an angle, a tag, a text, a picture) is outlined by its own box, turned with it, rather than an upright box round it.
- The shade the sun casts of what narrows as it rises, as a hood's canopy, is that of its shape: it was cast as if it were as wide at its top as at its foot.

## 2.8.1 — 2026-12-01

### Improved
- The Dimension tool draws one dimension at a time or in a chain, chosen in the bar above the tools. In a chain, each dimension starts where the last one ended and is placed as the first was: a click for its end, then one for where its line goes, so each takes its own direction and distance; Shift holds it level, upright or at 45°. A chain is one group, Dimension chain, to move or delete as one. They all went on the line of the first, which did not follow a plan that turns (#53).
- The dimensions Dimension the selected walls makes are grouped under the name Dimension chain, as those drawn in a chain.

### Fixed
- Move, Rotate, Offset and Fillet no longer show a line colour in the bar above the tools, where it did nothing.

## 2.8.0 — 2026-12-01

### New
- Doors and windows have a mark and a tag: Mark, under Tag in their properties, is what they are called on the plan, and Tag on plan draws beside each, outside its wall on the side it does not open to, a box with its mark over its width × height (1,01 × 2,11), upright however it is turned. Object › Number the doors and windows (also in the right-click menu) marks the selected ones, or all those of the plan with nothing selected, each kind counted apart after the first letter of its name (D01, D02… and W01… in English, T and F in German) from the top of the plan down and left to right, and turns their tags on. The table of doors and windows has a Mark column, one row for each mark, the marked ones first.
- Opening height, under Text in the properties of a dimension, of the Dimension tool and of a dimension style: a dimension across a door or a window writes the opening's height on the other side of the line, 1,01 over 2,11, as German plans have it (DIN 1356-1). It is found from where the dimension's ends are and follows the door's height. Set on the Dimension tool, it goes on the chains made by Dimension the selected walls and Dimension the plan too.

### Improved
- Areas follow the unit of the preferences in every drawing: rooms, tables of quantities and the CSV export write m², or ft² when lengths are in feet or inches, and numbers on the drawing take the decimal mark of the preferences, whoever made the drawing and in whatever unit it was begun. A drawing begun in feet kept writing ft² after lengths were set to metres (#62). The units are no longer a setting of the drawing (File › Drawing settings), and changing them is not a step to undo. The drawing is saved in your units, which is how the command line then draws it.

## 2.7.0 — 2026-11-30

### New
- Areas of drawn shapes: a rectangle, a polygon, a circle or an ellipse selected shows its area and perimeter in the Properties panel, and so do lines meeting end to end all round, as the shape they close, without joining them; several shapes selected are added up. Areas are in m², or ft² when working in feet or inches (#54).
- Chains of dimensions: once a dimension's line is placed, the Dimension tool goes on, each click adding the next dimension from where the last one ended, on the same line, as Rayon and other CAD programs do; clicking the last point again, a double-click or Esc ends the chain (#53).

### Improved
- Fillet joins the ends of the lines or walls clicked near, marked with a dot before each click, the two ends that will meet shown with the corner: it kept the side clicked, as in other CAD programs, which on walls that cross joined the other ends.
- Fillet joins two walls or lines side by side by a half circle at the ends picked, the shorter carried on level with the longer, and two nearly parallel, whose corner would be far away, by the arc that rounds them at their ends. An end it cannot join is crossed out, and the pointer on it says why: an end pointing away from where the walls would meet, ends facing away, walls too close to turn between. The radius field offers the largest that fits at the corner pointed at.
- The radius of Fillet is typed in percent of the largest that fits at the corner, so 100% rounds it as much as it can be, whatever its size; the unit beside it switches to a length, and back, turning the value typed into the other.
- Fillet rounds a corner even when the radius typed is too large for the two lines or walls clicked: it uses the largest that fits and says how large (a radius typed in metres was soon too large, and nothing happened). Its hints name walls as well as lines.

### Fixed
- The corner Fillet shows before the click stays while the pointer is on it, on what it lengthens or the arc it makes, and a click there makes it: it came and went as the pointer left the line it came from.
- The scrollbar of a panel no longer shows through a menu, a list or a window opened over it.

## 2.6.0 — 2026-11-30

### Improved
- A command can have several keyboard shortcuts: the + beside its shortcut, in Preferences › Keyboard shortcuts or the command list, gives it one more, and Backspace on one takes only that one away. A key another command has is no longer taken from it at once: a message says which command has it, and pressing the key again takes it.
- Fillet (`Shift+F`) works on walls: two straight walls clicked meet at their corner, joined, or, with a radius typed, are joined by a curved wall of that radius, of the thickness and material of the first. On a polyline, it says to take it apart into lines first (Object › Explode into lines).

### Fixed
- While a line, a curve or a spline is drawn, the point being placed shows what it snaps to, as before the first click, and snaps to the points the line has placed so far (and the stretches between them, for a straight line): it snapped without showing it, and never to the line itself.
- The empty drawing the app starts with writes its areas and lengths in the unit chosen in the welcome window or the preferences: chosen there after a first guess in feet, centimetres or metres still gave rooms in ft² (a drawing begun keeps its own, in File › Drawing settings › Units).

## 2.5.0 — 2026-11-29

### New
- Thirteen more patterns for fills and materials, drawn as sections and plans draw them: concrete (small stones and speckle), aggregate, gravel, sand, earth, stone, steel and glass where things are cut; bricks, herringbone, basketweave, hexagons and grass for floors, paving and ground. They are picked in the fill window from a grid of pictures, each drawn from the pattern's own strokes, and the Hatch modifier offers them too. Concrete among the common materials of the Materials panel takes the new concrete pattern; the dots that stood for it are now simply Dots. Earlier versions of the app show a fill of one of the new patterns without its pattern. Asked for in #51.
- A hatch is set where it is used: under the pattern chosen for a fill or a material are its sizes, each in a field of its own, and its angle: the length and course of bricks or planks, the length and width of a herringbone's blocks, the gap between lines; pebbles, grain and the other patterns are made larger or smaller as a whole. Larger or smaller, a pattern stays that pattern, under its name and its picture, and the preview above shows it at its size. A .pat file, as AutoCAD and Revit write them (Import .pat…), gives a pattern of its own, under the name the file gives it, its families of lines editable one by one. Object › Make into a material makes a material hatched with the lines and shapes selected on the plan, the box round them being one tile. Earlier versions of the app draw a hatch of changed sizes as the pattern it started from.
- The pattern of a fill or a material is chosen from a list showing each by its picture and its name.
- Join and Explode, in the Object menu and the right-click menu: Join lines end to end makes the selected lines and polylines whose ends meet into one polyline, whichever way each was drawn, closed when it comes back to where it started; Explode into lines takes a polyline, a polygon or a rectangle apart into a line for each side. The command list also finds Ungroup and Vectorize under "explode", and Repeat in rows and columns under "array".
- A picture can be the pattern of a fill or a material: a photograph of marble, of a carpet, of a pavement, laid in rows over the floor or the wall (Picture…, the last choice of the list of patterns). Its width and height (kept in proportion), how far each row is moved along, its angle and how see-through it is are set under it. It is printed and exported to SVG and PDF; DXF gets the fill's colour. The picture is kept in the drawing, and goes along when what it fills is copied into another one. A drawing with a picture as a pattern is saved in a new version of the format, which earlier versions of the app refuse to open, saying so. Asked for in #49.
- Marble: a pattern of veins, and five marbles among the materials (white, grey, black, green and pink), the veins light on the dark ones.
- Planks and Running bond were one pattern with other sizes, as were Grid and Cross-hatch: each pair is now one, Staggered rows and Cross-hatch, whose sizes and angle make the bricks, the planks or the tiles. What was drawn with them looks as it did.

### Improved
- Hatched floors and walls are drawn again faster after an edit: a plan of 144 hatched rooms took 113 ms for each step of a size of their pattern dragged with Alt, and takes 42. The preview of a pattern being dragged follows at every step, the plan a few times a second, and exactly when it is let go.
- What a panel under a rail shows lines up with the panel's name above it, 4 pixels further left than before, and ends as far from the right edge, clear of the scrollbar.
- A hatch is sized by what it draws (the length of a brick, the gap between lines) instead of by a Spacing that scaled the whole of it, and its angle and the weight of its strokes are set beside its colour. How see-through its strokes are is chosen in that colour: the Opacity of a hatch is gone, as it said the same; a hatch of a drawing made before keeps its look, shown in its colour. A fill or a material of a drawing made before that scaled or turned its pattern shows the sizes and angle it is drawn at. The common materials take their patterns as they come, timber a new Wood pattern (grain).
- Patterns are named by what they look like (stones and specks, pebbles, glints, double lines, grain, staggered rows, tufts…), materials by what they are: "Concrete" or "Glass" was both a material and a pattern. Forty-one materials ship, in eight families (masonry, wood, metal and glass, insulation, plaster and render, floor finishes, roofing, ground and outdoors), each drawn as plans usually draw it: they are in the Materials panel, listed by family, each family folding, and wherever a material is chosen, beside the drawing's own, and come into the drawing the first time they are used or changed. "Add common materials" is gone, as they are always there.
- Each material has a thumbnail on its row of the Materials panel, its colour with its pattern, and its name alone: how much is made of it, and deleting it, are in its settings. The materials made in the drawing come first, under Custom; All or In use shows every material or only those something is made of.
- Zoomed out, a hatch fades away where its lines come closer on the screen than a pixel or so, instead of turning into a grey that hid the colour of the floor or the wall: what shows is the colour of the material. Exports and printing draw the hatch as before. The dots of the sand pattern are larger and further apart: they were too small to be seen, on the screen or on paper. How close the lines are is taken as they are drawn: a fill of a drawing made before, asking its pattern finer than it can be drawn, faded away though its pattern was drawn at its finest.
- A material is dragged from the Materials panel onto the plan: a wall or the floor of a room under the pointer (anywhere on the floor, not only on the room's name) is shown made of it while it is dragged, any other closed shape with its look (its fill and its pattern), inside groups as well as out, and the whole selection when the pointer is on something selected (what selected groups hold included); let go there, it is done in one step to undo, let go elsewhere or Escape, nothing changes.
- Panels have no cross any more: a right-click on a panel's name, or on its icon in a rail, opens a menu that closes it (View › Panels opens it again).
- The search of the Components and Materials panels opens from a magnifier beside their buttons, sliding a field open at the top of the list; Escape empties it, then closes it. The cross that empties a search field is a light grey one, darker under the pointer.
- A click on a material in the Materials panel shows its settings in the panel (its name, then its fill, then its hatch, each under its heading, under a picture of it as it is drawn), in place of a small window; the arrow at the top goes back to the list.
- The materials that come with the app are a library: their settings show what they are made of, and change nothing, not even their name. Duplicate to edit makes a copy of your own, listed under Custom, to change as you like; your own materials can be duplicated too. One a file changed has Reset, which puts it back as it comes.
- Import .pat… is the last choice of the list of patterns, as it chooses one.
- The picture at the top of a material's settings in the Materials panel is dragged onto the plan as its row is.
- A floor is given a material, and only that: it no longer has a fill and a hatch of its own beside its material. One given a fill by a drawing made before still shows it, to be taken off.
- A material of the library has no Delete (it read as deleting it from the library), and goes by its name in your language, whatever language the drawing was made in.
- The list of materials, in the Properties of a wall or a floor, is no taller than 360 pixels and scrolls, its box to find one staying at its top.
- Deleting a material that walls or floors are made of asks what they should be made of instead, another material or none, and gives it to them: a floor no longer keeps a copy of the deleted material's look as a fill of its own.
- The eyedropper of a wall's or a floor's material is beside its Material choice, and takes only the material of the wall or floor clicked, a floor anywhere on it; above the pointer, it shows which material it would take there. The Floor section no longer has an eyedropper of its own.
- A wall or a floor of no material is not specified, and says so: Not specified comes first in the lists of materials, and such a wall is drawn in white (a floor in the light tint of rooms), on the screen, on paper and in exports alike. Tables of quantities count them under no material. The wall tool draws walls of the material last chosen in its bar. A drawing in which the default material had been given a look keeps it: its walls of no material are now of that material, and such a drawing is saved in a new version of the format, which earlier versions of the app refuse to open, saying so. The grey note beside the default material is gone, and so is the default material.
- A value dragged with Alt is written at most once a frame, the latest one: the drawing never falls behind the pointer, however long it takes to follow. A size of a hatch (a gap, a length, a picture's width) is dragged in steps of its own size, a fortieth of it, rather than a centimetre a pixel, which ran a fine gap down to nothing in a few pixels; and a hatch growing finer under the drag no longer jumps to a wider spacing over a large shape.

### Fixed
- The list of materials of a wall or a floor opens against its field: with many materials, it went to the top of the window.
- A list opened from a window over the editor no longer closes that window when it opens on a choice far down it: choosing a pattern again, after one at the bottom of the list, closed the fill window.
- A material's pattern is the same size on a wall as on a floor, however large: over a floor of more than a few tens of square metres, its strokes were drawn further apart (bricks twice as long, a parquet's grain twice as wide) to stay few. On the screen, a hatch is now painted from the rectangle its pattern repeats by; exports and printing still draw it stroke by stroke, widened over a very large shape.
- A material dropped on a floor, or chosen for it or a wall, takes off a hatch modifier it had, which went on drawing its pattern over the material's: the floors of the example drawing were hatched so, and are now of materials (oak parquet, herringbone parquet, tiles, hexagonal tiles).

## 2.4.0 — 2026-11-28

### New
- The sun: the Sun tool (`Shift+S`, with the room tools) puts a sun beside the plan, on a day and at an hour set in its Properties or by dragging it along its path through the sky. It draws the shade of the building on the ground round it and the patches of sun on the floors through the doors and windows, soft-edged and as long as you set them (the real sun's length unless you say otherwise), the furniture and the other wings of the building in the way, in colours of your choice, and lights the 3D views with their shadows. Where the building is, first taken from the computer's time zone, goes for the whole drawing; which way north is, for each page. A drawing with a sun is saved in a new version of the format, which earlier versions of the app refuse to open, saying so. Asked for in #48.
- Rich text: while a text is typed, a bar floats over it to make words larger or smaller, bold, italic, underlined, struck through or of another colour, to change the text's font and alignment, and to put a field ({page}, {date}…) where the caret is (Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+Shift+X, Ctrl+Shift+> and <, Ctrl+\ to clear). The font is shown by letters written in it and the field by an icon. With every word selected, its colour is that of the whole text, which can follow the layer's or a shared colour. Ctrl+Z goes back through the typing a word at a time, a change of font, alignment or colour included, and Ctrl+Y forward again. These are no longer in the Properties panel of a text, its colour included, and nor are its words: a text is typed where it is, by a double-click on it. A text being typed stays exactly where it is drawn, in one box. The words keep their look in SVG and PDF exports; DXF gets the words without it, and versions before this one show them plain.

### Improved
- A long list (the time zones) has a box at its top to find what you type in it, and is no taller than 360 pixels.
- A value dragged with Alt in Properties changes the drawing as smoothly as a drag on the plan does: the side panels and the 3D views wait until it is let go, instead of being drawn again at every pixel.
- In 3D views, every space the walls close has a ceiling, a room named there or not, as high as the walls round it (no longer as the highest wall on the page): a hall or a corridor seen through a door is no longer open to the sky. A courtyard or a terrace is made open to the sky in the Properties of its room.
- Typing a text, and dragging, are smoother on a large drawing: each key or movement no longer draws the side panels again, nor the whole plan, only the part of it that changed (half as much work at each key on a drawing of 800 objects).
- A double-click on a room's name selects the walls and dividers round it, to move or change them together.
- Several things selected are dragged together from anywhere inside the box around them, even from something not selected (the name of a room whose walls are selected); a click there, without dragging, still picks what is under the pointer.
- Panning or zooming right after opening a drawing with 3D views no longer stutters: the views wait until the plan stands still before they are first drawn, their first drawing takes a quarter of the time it did, and meanwhile each shows the picture it kept at the last save, softened.
- The elevations of a room's walls follow the pointer, in their row, to be put down where you click, instead of being put down below the whole plan, often far from where you were looking.

### Fixed
- Ctrl+Z undoes right after a choice in a list: it did nothing until something else was clicked.
- The box around a selected text is as wide as its words: every letter, a space or an i as much as an n, was counted more than half as wide as the text is tall, which made it a fifth wider than the box the text is typed in on a long line. Letters are now counted at the widths of the sans-serif they are drawn in.
- Moving all the walls round a room takes the room with them: its name was left behind where the room had been, in no space, and with rooms put in by themselves the space moved got a second room.

## 2.3.0 — 2026-11-27

### New
- Splines: the Spline tool (`Shift+B`, beside the Curved line) draws a curve that the points you click pull, as CAD programs draw a spline by its control points: it starts on the first point and ends on the last, passing near the others, and its points, joined by a dashed line while it is selected, are dragged to shape it. A line or a curve is made one with Make it a spline its points pull, and back with Straighten the line. A drawing with a spline is saved in a new version of the format, which earlier versions of the app refuse to open, saying so.
- A performance monitor (View › Performance monitor, or the command list): frames a second, what each part of the app takes, and the slowest moments, with a report to copy and send when something is slow.
- Dimensions follow what they measure: a dimension whose end is on a corner of a wall, an end of one, a side of a door or window or a point of an object keeps it there as that moves, the walls meeting a wall moved included.
- Dimension the whole plan, in the Properties of the Dimension tool (or Dimension the plan in the command list), puts down dimensions round the building, in a group: the whole above and on the left, the outer walls piece by piece with the sides of their doors and windows below and on the right. They are dimensions like any other, to move, take out or change one by one, and they follow the walls.
- The elevations a click makes of a room's walls come in a group named after the room (Elevations – Living room), and the four sides of the building made together in one named Façades: moved, hidden or found in Structure as one.
- Elevations are marked on the plan, and the mark is printed and exported: a circle with a triangle pointing the way the elevation looks and its number (the one its name ends with), in the middle of its line; the elevations of a room's walls share one under the room's name, a triangle and a number for each. Sections have none yet.
- Rooms come by themselves: when the walls drawn close a space, a room is put in it, with its name and area, as the Room tool puts one; a wall or a divider drawn across a room gives the part split off a room of its own, and moves the room out from under it. Spaces smaller than a square metre are left out, and a room deleted is not put back. Preferences › Drawing › Rooms turns it off.
- Saved settings for the Wall, Door and Window tools, to pick before drawing. With the Wall tool, Properties has Saved settings under its thickness and material: type a name under Save as (or keep the one suggested) and Save, and the thickness, the material and the layer in use are kept under it; pick it from the list, there or in the bar above the tools, to draw with them again. A door or a window is now set up in Properties before it is placed, its width, height, sill, type and the rest, as one placed is, and its settings are saved and picked the same way; the next ones placed keep them until you change tool. They are saved with the drawing, so a drawing kept with yours is a template to start from. Nothing drawn stays linked to them: what was drawn with them changes only when you change it. Saved again under the same name, they replace the ones of that name; the bin beside the list removes the ones chosen. A drawing with saved settings opens in earlier versions, which keep them without showing them.
- Elevations of a whole room, and of the sides of the building, from the Elevation tool (Shift+W). Inside a room, its walls light up, and a click makes a view of each, seen from inside, put down in a row below the plan. Beside an outer wall, that whole side of the building lights up, and a click makes its view, seen from outside, across the whole building, so that a part set back is seen behind the rest; with Shift, the four sides at once (with walls selected, of those walls only). Each comes with its automatic dimensions, and is an elevation like any other, to move, rename or set up in Properties. Beside an inner face, a click still makes the elevation of that face alone.
- Reports sent from the app can be followed in it: Report a bug or suggest an idea… becomes Feedback (Preferences menu), one window where a list down the side holds a new report and the reports sent from this computer or browser. Each opens with the answers written to it on GitHub and a box to reply, without a GitHub account; the reply appears under the report on GitHub, and opens it again if it was closed. The app looks for answers when it starts and every hour while it is open, and tells of a new one in the top right corner, opened by a click on it, until it is read or dismissed. Reports sent before this version are not listed. A reply can carry pictures and recordings of the app, as a report does, and the pictures and recordings of a report and its replies show in it. The reply stays at the foot of the window while the messages scroll above it. Closing the window keeps what was being written and attached, to a new report and to each reply. Esc closes the window wherever the focus was.

### Improved
- Dragging a view, and most edits on a large plan, are much smoother: what an edit leaves alone is no longer drawn again (a plan whose floors are groups of walls and rooms redraws none of them while a view is dragged), and the drawing is worked out once for the whole screen rather than three times.
- A viewpoint's view is shaded at first, Lines coming second in its choices.
- Drawing and moving walls stays smooth on a plan with many elevations: a view is worked out again only when something it can show changes near what it sees, not at every move of the pointer.
- A room's Properties are in three parts, each label short enough to read whole: its label (position, size, colour), what is shown under its name (area, perimeter), and its floor.
- The marker of a room's elevations gives the views that look the same way (two walls of an L-shaped room) one triangle, their numbers together, instead of triangles on top of each other; and an elevation's marker can be left off the plan (Marker on the plan, in its Properties).
- The Elevation or section tool is called Elevation. It still draws sections, and the command list finds it by "section" too, in the language of the app.
- Menu items and buttons that open a window, or do what they say at once, lose the "…" after their name (Preferences, Feedback, Object library, Drawing settings…); it stays on those that ask for something first, a file or a format (Open…, Save as…, Export…, Import…).
- Every list, window and menu that scrolls has the thin scrollbar of the panels, laid over its edge and shown while the pointer is over it or it scrolls, instead of the system's: nothing moves sideways any more when a scrollbar comes or goes.
- A report sent from the app (Feedback) whose title names an earlier report by its number, such as "#30 Answers", is added to that report on GitHub, where its answers are, rather than made a report of its own; a closed one is opened again. The link shown once it is sent goes there.

### Fixed
- Dragging several selected views by what one of them shows (a drawer, a door) moves them all, rather than picking that object.
- Dragging the name of a view selected with other things moves them all, as dragging any of them on the drawing does, not that view alone.

## 2.2.1 — 2026-11-24

### Improved
- In the perspective view, the door of an oven, and of a microwave, has a window of glass with the dark inside of the oven behind it, as on its elevation, in a base unit, under a hob and in a tall unit: its front was plain, like a cupboard's, and an image model rendering the view took it for one.

### Fixed
- The automatic dimensions of an elevation or a section are written in the unit set in the preferences, as the dimensions you draw are: they were always in millimetres. Their unit is shown in Properties, to be changed there (unless their dimension style gives one); those of views made before keep millimetres until it is changed.
- A paste right after a copy or a cut is immediate: it waited for the picture of the copy to be put on the clipboard, which on a slow computer took seconds.

## 2.2.0 — 2026-11-24

### New
- A window has an opening type: casement (the usual, as before), tilt and turn, fixed, or sliding, its panes then leaves on two rails, which makes a glazed sliding window, or with its sill at the floor a sliding patio window. A casement or tilt-and-turn window opens by its angle (Open angle, 0 for shut): its leaves swing into the room in pairs from where they meet, on the plan with their arc and in the perspective view; the pane left over of an odd number is hinged on the side chosen. A sliding window, and a sliding patio door, open as far as said (Opened, in per cent), the first leaf sliding over the next. A fixed window has no handles.
- The sink has one door or two under it, and a single door, there or on a base unit, is hinged on the side you choose ("Hinge"), its handle on the other.
- A range hood can be boxed in: its box as wide and deep as the hood, up to the ceiling.
- A wall cabinet can go up to the ceiling (Up to the ceiling): it is then as high as the wall behind it, from its underside, in elevations and in the perspective view, and follows that wall when it is made higher or lower, or the cabinet hung higher. Its height shows in Properties; typed there, or dragged in an elevation, it is that high and no longer up to the ceiling.
- A tall unit is made of sections from the floor up, each with its own height: a door (two leaves meeting in the middle on a unit 80 cm wide or more, as before), a drawer (several are stacked, a section each), an oven, a microwave, a built-in fridge or freezer, an open niche (set into the unit in the perspective view), and the unit is as high as they are. A link under the list (Add a full-height filler, shown while it has none) puts in a filler: a plain panel as high as what the others leave, which takes the unit up to the ceiling, the top of the wall behind it, and follows that wall; it is dragged to any place among them, and taken out by its cross. Properties lists the sections as they stand, the top one first, one line each (what it is and its height, a filler's shown, not typed; a section made another takes that one's usual height, a fridge 122 cm, a drawer 24 cm), dragged by its grip to another place, taken out by its cross, one more added on top by the + beside their headings; the unit's height shows, worked out. Contents still gives a unit its sections to start from, as before, and such a unit keeps the height typed for it. In an elevation, the line between two sections of the selected unit is dragged up or down.
- A high chair, for an island or a bar (its seat at 65 or 75 cm), with a low back or none, as a stool.
- Viewpoints, to see a room in perspective and have it rendered by an image model. With the Viewpoint tool (`Shift+P`, with the room tools), click where you stand, then the way you look: the plan shows a dot and what it sees (on screen, to place it: it is never printed nor exported), and its view at eye height, in a frame of its own put on the plan, beside it (moved by its name, sized by its sides and corners as a rectangle is, which give the picture its shape, panned and zoomed with the plan, and printed and exported as it is drawn; Zoom to fit takes them in; a first click on it selects it, as on a group; then a click in it selects what it shows there, a wall, a door or a piece of furniture, to change it in Properties, or its viewpoint where it shows nothing; what is selected, there or on the plan, is lit in the view, tinted and outlined in blue (not in the pictures saved or copied); a drag in it looks around only while its viewpoint, or what was clicked in it, is selected, and otherwise selects its viewpoint; the views wait while the plan is being edited, zoomed or panned, so that it stays smooth: a view keeps its picture, stretched, and is drawn again once the plan stands still, and one out of sight is kept, back at once), with what it is set to in Properties. The view shows the walls at their heights, the doors and windows cut through them, the furniture raised from its outline to its height, a ceiling over each room. It follows every change to the plan. On the plan, its mark is always as long: dragged by its eye, it moves, looking the same way; by its tip, it turns. Over its view the pointer is the arrow, as a click selects; the hand shows only while a drag looks around. A 3D view is painted with the plan, where its viewpoint is in the order of Structure: what is put over it (a text, a shape, a title) shows over it, and a click there selects that. Its right-click menu, and its eye's, zoom on the eye, on the plan, or on the view (Zoom to the eye, Zoom to the view; for an elevation or a section, Zoom to its line), going to its page if it is on another. A 3D view can be shown on another page than its plan, a sheet of views: cut and pasted there, or moved with Move to page in its right-click menu, whose pages open beside it when the pointer comes onto it (where a right-click on a 3D view now opens the menu of its viewpoint). It keeps looking at its plan, which shows its eye: clicked there, the eye selects the view, to move or turn it on the plan. Its Properties say which page's plan it looks at (Plan on page), to be changed there; elevations and sections do the same, and a click on their line, on the plan, selects them wherever they are shown. Pasted back on the plan, or pasted with the walls it looks at, it is the plan's own view again. Its camera can be fixed (Fixed in place, under Camera in Properties): it then keeps where it stands and the way it looks, dragging in its view and the wheel over it leave it as it is, the wheel zooming the plan, and its eye cannot be dragged on the plan. Apart from that, the view locked as any object (Status, or its layer locked) stays where it is on the plan and as large, its camera still free; a click on its name above it, which shows a padlock, selects it, to unlock it in Properties. It shows only the building you stand in: other plans drawn on the same page (another floor, an elevation) do not show through its windows. The view is drawn as lines on white, shaded, or as a depth map, of the shape of its frame (16:9 as it comes); save it as a PNG of 1920 pixels its long side or copy it, with a description to give an image model with it, laid out as prompts that work are: a photorealistic interior render based on the attached view, its layout, camera angle and proportions preserved, the scene in your own words, the interior's style, the lighting, then the photograph as the viewpoint takes it (its lens in mm, its eye height, level or tilted, f/5.6, magazine photography); copied by a button under it. It does not list what is in view: the picture shows it. Properties shows, after where it stands and looks, how the views are drawn, with the picture to copy or save, then the camera (the lens, as the focal length of a full-frame camera, 26 mm by default, its angle beside it; the eye, 1.5 m above the floor unless said; the tilt), then the description and its Copy button; where the viewpoint stands and looks is set by dragging the view and on the plan, which Properties shows; the ends of the arc on the plan are dragged to make the view wider or narrower. A tilt looks up or down from level (vertical lines then converge, as in a photograph). Dragging the view looks around from where you stand, left and right, up and down, as you would turn a photograph; dragged with the middle button (the wheel), or with Shift, it moves where you stand, sideways, and your eye up and down; the wheel turned over it walks you forward and back, and with Ctrl (or a pinch on a touchpad) changes the lens. The viewpoint follows on the plan, and each drag is one step to undo. The sink and the hob are modelled in 3D: the sink's bowls sunk into the worktop with steel bottoms, its draining board and its tap standing over them; the hob's black glass with its zones. So are the doors and windows, every setting shown: a window its frame, a sash for each pane with its handle, one, two or three sheets of glass as glazed, and its sill outside; a door its lining and architraves, and its leaves as its type says, hinged and opened at their angle on the side chosen with a handle on each face (seen from the room they open into; from the other side the doorway is left clear, where the leaf seen through it would seem to close it), hung on the wall under their rail, in the wall for a pocket door, glazed on their rails for a sliding glass door. So are the range hood (its canopy narrowing to its chimney, which goes up to the ceiling, flat, or boxed up to the ceiling), the kitchen units (the plinth set back under the fronts, the worktop reaching past them), a worktop alone (a slab at its height, not a block down to the floor), the chairs and the office chair on their legs or base, the sofa and the armchair, the desk, and the table with its chairs. Every other object shows on its faces what the plan and its elevations draw of it, in lines that stay visible from afar: a base unit its doors and handles, an oven its door, a tall unit its appliances. For the description, a style is chosen among ten (Scandinavian, Japandi, industrial, Haussmann…), a light (morning sun, golden hour, evening with the lamps on, night…; daylight unless chosen), and the scene described in words of your own (a herringbone oak floor, a bowl of fruit on the island). A viewpoint stays on its page: made into a component with what is around it, it is left out, its view still shown, and alone it is not made into one. A drawing with a viewpoint is saved as version 6 of the format, which 2.1 and earlier versions refuse with their "newer version" message; one without opens in them as before.

- The straight stair is modelled in the perspective view: its steps climb its Height (new, from its floor to the floor above, 2.70 m unless said, shared among one rise more than it has treads, the last onto the floor above), and the ceiling of its room is open over its flight. A stair drawn on the floor it arrives at says Goes: Down (Descend): it then comes up from the floor below, its foot there and its top here, through an opening in the floor with the walls of the stairwell round it; on the plan it is drawn as before, its arrow to its top. The L- and U-shaped and spiral stairs are not modelled yet.
- A curtain, in the object library under Living room: a rail against a wall (its length, its height and how far it stands from the wall), with one panel or two, open as far as said in per cent. Its folds gather at the ends of the rail as it opens, deeper as they bunch; a single panel gathers at its start, and mirrored, at the other end. Elevations draw it hanging from its rail to the floor, and the perspective view its folds.

### Improved
- A selected door or window shows two arrows beside its wall: a click on the one across the wall opens it to the other side, a click on the one along it changes its hinge, where it has one to change (a door of one leaf, a casement window of an odd number of panes). Each click is one step to undo. The command Open the selected doors and windows to the other side of their wall does the same for every door and window selected.
- Adding a page (the + of the Pages panel, or the Add page command) now shows the new, empty page, as duplicating one does.
- An elevation or a section dimensions more by itself: under the sockets and switches, the sides of the doors, windows and furniture along the floor (a kitchen's units one after the other), then the face from end to end; a window's sill and top, a door's height and the underside of what hangs off the floor (a wall cabinet) beside each; and the height of the wall at its start. With nothing fixed on its face it drew no dimension at all.
- The dimensions an elevation or a section draws by itself are listed under it in Structure, as Automatic dimensions: selected there, Properties chooses which rows they draw (what is fixed on the face, along the floor, end to end, the heights) and their dimension style; removed, the view draws none, and its menu adds them back (Add automatic dimensions). They no longer dimension the underside of what stands on the floor, nor the few millimetres between two units. A drawing whose views drew their dimensions keeps them so.
- Structure lists the parts of a 3D view and of an elevation under it, named as the sections of Properties that set them: its Camera or Line of view, and its Representation (then an elevation's dimensions and notes). A camera or line on another page is shown faint with that page's name, and a click goes there. Picked by a part (its row, or its eye or line on the plan), a view opens Properties on that part's section, the others folded until a heading is clicked; selected whole, by its row or its picture, both parts are lit and all of it is shown.
- A 3D view or an elevation drawn on another page than the plan it looks at is listed in Structure on both pages: on the page it looks at, at the top, faint, with the name of the page it is drawn on. Its parts say which page each is on, and a click on one goes there.
- The lock that keeps proportions now works for a 3D view: its width and height typed in Properties change together, and its corners keep its shape when dragged (Shift does the other, as for shapes on the plan).
- A shape stacked over a 3D view or an elevation hides its name and its frame too, as it hides its picture; they show again while it is selected.
- Export the selection… on a right-click: a paper opens the export window on a PDF of its sheet, anything else on a picture of what is selected alone (SVG, PNG or DXF). The export window says what goes in the file, then its options, each under its heading; a page or the selection is chosen there.
- A paper's Properties are in sections: under Geometry, where it lies, its format, which way up and its scale (the 100 of 1:100); then its title block; then what is on every sheet. The explanations are said when the pointer rests on what they explain.
- A selected elevation or section is lit by its outline alone, and by its line on the plan; what it shows is lit only once picked in it.
- A 3D view prints and exports (PDF, SVG, PNG) at its place on the sheet, as it is drawn on screen. The drawing keeps a picture of each view, made again when it is saved or exported, so that the command line and agents print it too.
- A 3D view's Properties are set out as an elevation's: under Representation, where its view is on the plan, how large and how it is drawn; under Camera, its eye, the point it looks towards, the page whose plan it looks at, its lens, eye height, tilt and whether it is fixed. Its eye and the way it looks were labelled X1, Y1, X2, Y2.
- An elevation or a 3D view is taken whole by the first press, as a group is: dragged then, it moves, and a click selects it; once it is selected, a click in it selects what it shows, a drag of that moves it in an elevation and looks around in a 3D view. What is selected already (a socket picked on the plan) is dragged in an elevation at once. A drag in a 3D view whose camera is fixed moves the view too. Before, a press on an elevation took the socket or unit under the pointer, and moving the view moved them by mistake.
- An elevation's Properties: its Representation (its position, its scale, the 50 of 1:50, read against the sheet it lies on, or 1:100 on none, dragged with Alt as any number, and the walls in front, formerly Show walls), then its Line of view (the page whose plan it shows, when the drawing has several, and the start and end of its line, its depth).
- An elevation or a section holds what is drawn on it, as a group does: its dimensions, texts, notes and lines are listed under it in Structure, and are drawn in its own coordinates, so that they move, grow and are copied with it, and a dimension says the real length whatever its size. Double-click it to go into it and draw them there, on its drawing, the rest of the page faded around; Escape comes back out. A dimension drawn on it from the page goes into it too, and so does one dropped on its row in Structure, staying where it is seen; dragged out, or copied out and pasted on the page, it is where the view drew it. Its dimensions stay over what they measure when the start of its line moves (its end dragged, the wall grown at that corner). Walls, furniture and what else is of the plan stay on the plan.
- An elevation or a section is labelled as a 3D view is: its name above it selects it (locked too), moves it when dragged, and opens its menu (Zoom to its line, Zoom to the view, Move to page); and while it is selected, its corners make it larger or smaller, the corner across staying where it is, and the middles of its left and right sides show more or less of the wall, its line longer or shorter at that end, on the plan too. It can be drawn at a scale of its own (Size in Properties, as a share of the plan: 200 % draws it at 1:50 on a sheet at 1:100), its dimensions still saying the real lengths, and what is dragged in it moving as much on the plan as it should.
- An elevation or a section is one object, the view, which holds its line: there is no line of its own left in the Structure list, and deleting the view leaves nothing behind. Its line shows on the plan as before, and a click on it selects the view; dragged there, the line moves nearer or further, the view staying where it is drawn. Moved, turned or mirrored with the plan it looks at, its line goes along, and a section goes with its plan moved whole; moved alone, only where it is drawn changes. Copied alone, a view looks where it did, pasted on another page too; copied with its walls, it looks at the walls pasted. Its line's ends and depth are in its Properties, where the list of view lines is gone. Drawings with an elevation are saved as version 6 of the format, which 2.1 and earlier refuse with their "newer version" message; opened, each view takes its line, and a line that had no view becomes a line of dashes and dots where it was, so that nothing disappears.
- The line an elevation or a section is taken from is drawn on the plan to work with, on screen only: plans no longer print it, nor export it (PDF, SVG, DXF, PNG, the picture of a copy), unless Viewpoints and view lines is ticked in the export window, which then prints the lines of views and the eyes of viewpoints as they are drawn on the plan; the choice is kept for the next exports. The elevations themselves print as before. A printed section mark, with its reference, is to come.
- A copy (Ctrl+C) pasted into WhatsApp, a mail or a document comes out as a picture of what was copied, no longer as a long text (a picture copied alone comes out as it is); pasted into a drawing it is pasted as before. In Firefox and Safari, which keep no drawing on the clipboard but as text, some programs may still paste the text.
- A percentage in Properties, as how far a curtain or a sliding window is opened, is set with a slider, its number in a box beside it; slid, typed or dragged with Alt, it stays between 0 and 100, and a slide is one step to undo.
- A sliding window, or a glazed sliding door, opens either way: Slides to Right (as before) slides its left-hand leaf over the next, Slides to Left its right-hand leaf, on the plan and in the perspective view. Other side still turns it to face the other side of the wall.
- The sill height of a door or a window is its Z in Properties, beside X and Y, as the height above the floor is for anything else, rather than among its own settings.
- A radiator has a height (of its body, 60 cm as before, from 15 cm above the floor for the one under Heating), set in Properties or by dragging its top in an elevation; the electric radiator too, its bottom staying where it is.
- In an elevation, what is dragged (an object, a side of it, the line between two sections of a tall unit) also lines up with the level lines drawn across the objects beside it (under a door, the edges of an oven, a microwave or a fridge, between two drawers), a line showing where, and an object moved up or down lines up its own lines with theirs: the fronts of tall units side by side are made as high.

### Fixed
- The icon of the tool in use stays white on its blue when the pointer is over it; it turned black.
- A paper inside a group is exported as PDF: the export window lists it, and its sheet holds all that is on its page, not only what is in its group, without the other papers of the group.
- On Linux, a drawing saved under a name typed without its extension is saved as a .opencalque file, as on Windows and macOS (an export as .pdf, .svg, .dxf or .png); it was saved under the bare name, which the file manager took for a text file. Saving over a file that is there already asks first.
- A DXF export says in its header that it is in millimetres, as its coordinates are. It said no unit, and programs that took metres for it read the plan a thousand times too large.
- In an extension written as data, a path that is not closed and has rounded corners keeps its two ends, rather than being rounded as if it were closed (which cut off its ends and curled it back on itself).

## 2.1.0 — 2026-11-22

### New
- A grid of the drawing's own: in File › Drawing settings, set Grid › Spacing to Always the same, then give how far apart its main lines are and into how many parts finer lines divide them (910 mm divided into 2 for the Japanese module, with lines every 455 mm). Drawing, moving and snapping go by the finer lines at every zoom; zoomed far out, only the main lines show. The grid is saved with the drawing, and Changes with the zoom brings back the usual one.

### Improved
- In the Materials panel, a click anywhere on a material opens its fill and pattern, not only a click on its small swatch. A double-click on its name still renames it.

## 2.0.1 — 2026-11-22

### Fixed
- A door or a window put where another wall meets its wall slides along it to the nearest place clear of that wall, rather than opening onto it with the wall standing in its doorway.

## 2.0.0 — 2026-11-21

### New
- A door can start above the floor, as a window does: its Sill height (in its properties, 0 by default) raises it, for a threshold or the room a floor's finish needs under it. Elevations and sections draw it from there, and dragging it up or down in them sets it.
- An AppImage for Linux on ARM, such as a Raspberry Pi 4 or 5 on a 64-bit system, beside the one for Intel and AMD processors. It updates itself as the other does.

### Improved
- Panels are redesigned. Panels sharing a place are icons in a column down its side, and a panel alone shows its icon and name at its top, with its buttons; no panel says its name twice, and none hides behind a "···". By default Structure stands alone under the other panels: View › Reset the panel layout brings a saved arrangement to it.
- Moving panels: a blue line shows where a panel will go, a panel joins another when dropped in its middle, the far left or right of the window makes a new column, and Escape gives the drag up. A panel keeps its size when it lands in a place of its own, and panels move one at a time.
- Every row of a panel stays on one line, however narrow: a long name ends in "…" and shows whole on hover, and a row of small pictures to choose from becomes a list that shows them.
- Panels scroll with a thin bar laid over their edge, instead of one taking a strip of the panel.
- Icon buttons look the same everywhere: light grey until the pointer comes over them, dark when switched on (a lock, a hidden object). Everything that can be clicked shows the pointing hand.
- Shorter texts: an empty panel says so in a few words, and the long explanations in Properties, the assistant, Structure and Dimension styles are gone.
- In Properties, X, Y, Z, the rotation and W, D line up, and keeping width and depth in proportion is a link. With it on, resizing from a corner on the drawing keeps the proportions too, furniture included; Shift does the opposite.
- The assistant takes pictures through the Claude Code CLI too. Its new-conversation and delete buttons are gone: the list of conversations, /new and /clear do the same.
- The Preferences window no longer has an empty strip down its sides.

## 1.14.0 — 2026-11-20

### New
- A report of a bug or an idea can show what you mean: Capture an area hides the window, freezes the app and lets you drag over the part to take (a click takes all of it), and Record an area records the part you drag over while you use the app, for 30 seconds at most. Up to six pictures and two recordings go with a report, each shown as a small tile that opens larger and can be taken out, as can the open drawing and the errors. The desktop app takes them without asking; a browser asks to share the tab first.

### Improved
- Reporting a bug or an idea: the kind is chosen with two tabs side by side instead of a list, and what happened and what you expected are written in one description.
- The panels, the preferences and the windows keep the room of their scrollbar: one appearing as a panel grows short, or as a page of preferences is longer than the last, no longer moves what is in them sideways.
- With the Select tool, what the pointer is on is outlined in thin blue as it passes over it, however many groups it is in: the lines of a wall, a door, a piece of furniture, the box of a component or a text. When it is in a group, the group a click would select is shown by a faint dashed box around it.
- A fresher welcome window: what is new in this version sits in its top right corner, unsaved work to bring back stands out in a box of its own, and no line of it breaks in the middle of a sentence.
- About keeps to a short line of links: the source code and the licences, and the downloads in the browser. Reporting a bug and looking for a new version are in the Preferences menu and the command list.
- A double-click on something in a group goes straight to it, however many groups it is in: inside the group that holds it, with it selected. Escape climbs back out one group at a time, leaving the group you came out of selected. It stops at a component, which a second double-click opens, as before.
- A floor plan imported to trace over, from a PDF or a picture, is kept twice as sharp: up to 8192 pixels on its longer side instead of 4096, so that small writing and thin lines on a large sheet stay readable (an A1 PDF comes in at about 250 dpi). A drawing holding a large scan is a few megabytes heavier for it.

### Fixed
- A click picks what is under the pointer rather than what is drawn over it a few pixels away: a wall next to the words of a note, a door at the tip of an arrow, are no longer passed over for them.

## 1.13.0 — 2026-11-20

### New
- Report a bug or suggest an idea from inside the app, with no GitHub account: from the welcome window, the Preferences menu, About or the command list. The report is posted as a public issue on GitHub, where the answers are written, with the version, web or desktop, the system, language and screen size; you can also attach the open drawing (without its pictures), a picture of the drawing area and the errors the app ran into. Everything that is sent is shown before you send it.
- A banquette among the dining furniture: a bench built along the wall, its back against it, as long as it is pulled, with a seat for about every 60 cm. Its back is of cushions, a panel or none (Back, and its Height); its base is closed, has a drawer under each place, or stands on legs (Base); a panel can close either end (End panels). Elevations draw all of it from in front and from the side.
- A fireplace under Heating, against the wall by its back, in two styles: a cassette, a closed insert behind glass set in its chimney breast, or an open hearth, its firebox open to the room and its slab on the floor in front (Hearth). Elevations draw it from in front and from the side.
- Preferences › Keyboard shortcuts › Mouse and trackpad says what you scroll with: a mouse, whose wheel zooms, or a trackpad, on which two fingers move the view. Automatic, as before, can take a mouse with a fine wheel for a trackpad and move the view instead of zooming; choose Mouse then. The setting it replaces, under Drawing, is read as Mouse if the wheel zoomed and Trackpad if it moved the view.
- Three more sliding doors under Door › Type: a single one hung in front of the wall that slides along it, a double one whose two leaves part, and a pocket door that slides into the wall. On the plan, each is drawn shut with, dashed, where it slides to and an arrow; Slides to says which way the single one and the pocket door go, and Other side which face of the wall they are on.

### Improved
- Every list to choose from (in Preferences, the Properties panel, the drawing settings, exporting, the assistant) opens the app's own list, drawn as its menus are with what is chosen ticked, instead of the system's. Arrows, Enter, Escape and a first letter work in it as before.
- The sliding door that was there, now called Sliding patio door, is drawn as one in an outside wall: its frame at each side and its leaves on two rails, each overlapping the next, two to four of them (Leaves). Drawings keep their doors, which look the new way.
- A door shows only what means something for its type: Hinge for a single door, Open angle for a hinged door, neither for a sliding one.

### Fixed
- A door or a window can be selected by clicking anywhere in the gap it makes in its wall, so a door set to Opening only, drawn as nothing but the hole, is no longer nearly impossible to pick. Double-clicked through the group it is in, it is selected inside the group in one go.

## 1.12.0 — 2026-11-17

### New
- Under Heating, the outdoor unit of a heat pump, a gas boiler and a water heater. The heat pump's unit stands against an outside wall by its back, with its fan and the compartment its pipes come into; given a height above the floor, it is on brackets. The boiler hangs on the wall at 1 m to its underside, its flue on top. The water heater is a round tank against the wall, which a height above the floor hangs on it. All are resized by their sides and drawn in elevations.
- A shower head, fixed on the wall at the height of its mixer (1.10 m) over a shower tray or a bathtub: a column with an overhead shower and a hand shower, a slide rail with its hand shower, or a head on its arm. It goes against the wall it is put near, as a socket does; on the plan, the head over the tray is dashed, and elevations draw the fittings.
- The vanity unit under a washbasin (its drawers or doors, chosen under Below) can stand on feet down to the floor rather than hang on the wall: On feet, in its properties.
- A single bed (90 × 190) beside the double bed (160 × 200), which was called Bed: both are the same adjustable bed, at two sizes.
- A title block down the right edge of the sheet, as US sheets have it, for every sheet of the drawing: File › Drawing settings › Title block › Down the right edge. Each entry is under its caption, in the language of the app when it was chosen: the project, client and address at the top, then the sheet's revisions, typed one per line in its properties as mark | date | description and drawn as a table, who drew it and the date; the sheet title, its scale and format and the sheet number, in large letters, at the bottom. The block in the corner stays the default and is unchanged.

### Improved
- The toilet, the wall-hung toilet and the shower tray go against the wall they are put near and turn to stand out of it, as the washbasin does, and follow the wall when it moves. They are resized by their sides (the shower tray's rim and drain keep their size) and drawn in elevations, the wall-hung toilet off the floor with its flush plate on the wall. Toilets and shower trays already placed are still components, which do not go against walls: place one of the new ones, then replace the old ones with it from the Components panel (the replace button of the old one's row).
- The bed goes against the wall by its headboard.
- The desk and its office chair are two objects: the office chair is in the library under Office, and is placed, turned and moved on its own. Desks already drawn keep their chair where it was, as a chair of its own beside them.
- Drawings with a desk placed in this version are of format version 5, which 1.11 and earlier refuse with their "newer version" message, so as not to draw a chair that is not there. A drawing without one, or whose desks were all drawn before, is still written as before and opens in them.
- The properties of a selected object no longer have a Component field to swap it for another: it read as a description of the object, and changing it replaced it. To make every placement of a component or model another one, keeping where each is, use the replace button of its row in the Components panel.
- In elevations, a toilet shows its lid: closed over the seat of one standing on the floor, raised against the wall over a wall-hung one.

## 1.11.0 — 2026-11-17

### New
- The properties of every placed object begin the same way: X, Y, Z on one row (Z its height above the floor, empty for on the floor), its rotation, then W, D, H (width, depth, height) on one row, which can keep their proportions; what is its own (a unit's contents, a door's leaves) follows under its name. For a placement of a component, W and D stretch it and H is its component's height, which every placement shares (it replaces "Height in elevations").
- Any object, and any placement of a component, can stand off the floor: its Z, empty for on the floor, is typed in its properties, dragged there with Alt, or set by dragging it up or down in an elevation, which draws it at that height. Resting the pointer on it says what it is measured to: the underside, or the centre of a socket or a switch. Kitchen units, wardrobes and furniture included: nothing is kept on the floor. Doors and windows still go up and down by their sill.
- In an elevation, the object selected has a grip on each side that can be dragged, whatever the object: its left and right make it wider or narrower (deeper or shallower seen from its side, a door or a window along its wall), its top taller or shorter, its bottom raises its underside with its top staying where it is. The side across stays where it is. On a placement of a component, its height is the component's, and so every placement's.
- What is dragged or resized in an elevation lines up with what is beside it: its sides with the sides of the next unit (flush against it) and with the walls, its middle with theirs, its top and bottom with their tops and bottoms and with the floor, a line showing where; else it goes by steps of the grid. Alt lines up with nothing.
- The US sheet sizes: ARCH A to E, with E1 (9 × 12 to 36 × 48 inches, 24 × 36 being ARCH D), and ANSI A to E (Letter, 11 × 17 and up), upright or lying, printed to the PDF at their size in inches. A paper is given one in its properties, where the formats are listed by series, and the Paper tool offers the series chosen beside its scale, or in Preferences › Units; ISO stays what it offers until another is chosen. A paper already drawn at one of these sizes now names it in its title block, where it gave its size in millimetres.
- Pulling the corner of a US sheet (ARCH or ANSI, or a paper at a US scale such as 1:48) keeps it at the scales of US plans: 1/4" = 1'-0" (1:48) goes to 1/8" (1:96) or 1" = 10' (1:120), where it went to 1:50 or 1:95. A paper at 1:50 or 1:100 keeps to those round scales.

### Improved
- The properties of every kind of object read in the same order: Selection (its name, layer and status only), Geometry, then what is its own, each in a section under its name (a wall's Material and Ends, a paper's Sheet, a group's contents, what a placement is of with its parameters), then its look. Selection is counted only when more than one object is selected. The notes on how to curve a wall and where a material's look is changed are gone: the Curve field and the Materials panel say it.
- A wall's end is detached, and joined again, from the pictures of its joints: one more shows the two walls apart. Picking any other joint on a detached end joins it again with that joint. Where more than two walls meet, two pictures say joined or not.

### Fixed
- A corner of walls drawn by a face (Reference line on a face) is rounded or cut off when asked: the corner of walls drawn by their outer face stayed sharp whatever was chosen, and that of walls drawn by their inner face was rounded twice as wide. It is now a circle touching both outer faces (or a cut between where it touches them), as wide as the thinner wall, so it looks the same whichever line the walls are drawn by, and walls of different thicknesses get a true arc rather than a curve with a bump in it. Drawings with such corners rounded or cut off draw them so from now on.
- What is hidden on the plan is left out of its elevations and sections too: an object, a door or a window, a wall, hidden or on a hidden layer or in a hidden group.
- An object inside a group, picked where an elevation shows it, stays selected while it is changed: dragging its height with Alt no longer stops after the first step.
- In feet and inches, a length exactly half-way between two fractions of an inch always rounds up: 3 5/8" at the nearest 1/4" reads 3 3/4", where it could read 3 1/2" like 3 3/8" (about one such length in ten rounded down).

## 1.10.2 — 2026-11-17

### Improved
- Moving an object, it goes against the side of a neighbour in its row from twice as far as it lines up with anything else, before any other lining up, so a kitchen unit, a sink or a piece of furniture is set flush against the one beside it rather than lined up with something nearby. Its side no longer lines up with the middle of something more than twice its size, such as a long wall; and it is put at equal gaps from its neighbours only where nothing else lines up.

### Fixed
- A kitchen unit, a sink, a hob, a washbasin or anything else that stands against a wall, moved near a wall, no longer jumps half its width to put its middle under the pointer: it stays where it was taken. It goes against the wall as soon as its side comes near it, turned round to stand with its back on the wall if it faced the wrong way, wherever it was taken; before, one turned the wrong way had to be pushed through the wall. Along the wall, it goes flush against the unit beside it and into a corner against a pillar or the wall across, which it no longer goes through when pushed further, on walls a hair off level too, as traced ones often are, and follows the pointer smoothly in between, pulled by nothing else, where before it lined up with nothing.
- With Snap to grid off, moving an object, on the plan or in an elevation, and dragging its handles follow the pointer, rather than jumping by steps of the grid (50 mm at some zooms).

## 1.10.1 — 2026-11-16

### Fixed
- The command line stops quietly when what reads its output stops reading, as `opencalque schema | head` does, rather than printing an error.

## 1.10.0 — 2026-11-16

### New
- Switches linked to the lights they control: the Connect tool (`Shift+C`, in the Object menu, or Connect in the right-click menu of a switch or a light), then a click on a switch, a dimmer or a push button and a click on each light or socket it controls. Each link is drawn as a dashed curve from one symbol to the other, as on an electrical plan, and follows them when they move; a click on a light it controls already unlinks it, and a click on another switch goes on from that one. A link says what controls what, whatever carries the order, so a wireless switch and a smart plug are linked as a wired switch and a light are, and a light switched from two places is linked to both switches. The second button of a double switch is chosen in the link's properties. While the tool is in use, the lights that nothing controls are marked in amber; the properties of a switch list what it controls, those of a light what controls it. Removing a switch or a light removes its links; copying them together copies their links. The assistant and other agents can make links and read what controls what (`read_controls`).
- More to link: a motion detector, a roller shutter and its switch, a thermostat (which an electric radiator can be linked to) and a wireless switch, for smart home systems, in the object library's electrical symbols, each drawn in plan and in elevations.
- A link is bowed by dragging the middle of its curve, more, less, or the other way; it goes on the layer of its switch, so that hiding the electrical layer hides the links too.
- "What controls what", a table to put on a sheet as a legend: each switch with its symbol and the lights, sockets and shutters it controls ("Ceiling light ×2, Socket"), kept up to date as links are made.
- A kitchen made of units, all resized by their sides: base units with doors, drawers, a drawer over doors or an oven, with their worktop or under one of their own; a worktop on its own; tall units holding an oven and a microwave, an oven, a built-in fridge or shelves; a dishwasher and a washing machine; a range hood with a chimney or flat, fixed at the height of its underside; and a splashback of tiles or plain.
- For the bedroom, a bedside table, a chest of drawers (in two columns from 1.2 m wide) and a wardrobe with hinged or sliding doors.
- A sofa of any number of seats, an armchair, a chair and a desk with or without its office chair, resized by their sides; and a vanity unit with drawers or doors under a washbasin ("Below").
- Extensions written as data can say how an object looks in elevations from the side and from behind (`"side"`, `"back"`), beside its front.
- Drawings with links are of format version 4, which 1.9 and earlier refuse with their "newer version" message. A drawing with no link is still written as before and opens in them.
- The command line and the MCP server are on npm as `opencalque`: `npx -y opencalque mcp` gives Claude Desktop, Claude Code, Cursor or any other MCP client the drawing tools on files, and `npx opencalque <command>` runs the CLI, with nothing to clone. The package carries only the Latin, Greek and Cyrillic font: a PDF of Chinese, Japanese or Korean text made from it leaves those letters out, and says so.
- opencalque.com says what OpenCalque is to those that do not run the editor, search engines and language models among them: a page at /about/, /llms.txt and /llms-full.txt (the format and its operations explained for a model, with a complete example drawing), and the JSON Schemas at /schema/, which now say where they live (`$id`) and what they describe (`title`).

### Improved
- The floating toolbar can be set up by dragging, in Preferences › Toolbar or by a right-click on the toolbar: its buttons and separators from left to right, with a preview, a button that lists several tools shown open with its tools under it. A row is dragged between two others to move it, onto a button to put it in its list, out of a list to give it a button of its own, or out of the toolbar; what is not in it (the Connect tool, the dimension, the elevation…, and separators) is dragged in. Toolbars can be saved under a name and switched between at the top of the page; "As it comes" is always there.
- Redo is in a list that opens from the arrow beside Undo in the toolbar, rather than a button of its own (`Ctrl+Y` and `Ctrl+Shift+Z` as before). The lists that open from the toolbar's buttons are no longer hidden under the view bar in a narrow window.
- On a trackpad, two fingers move the view and a pinch zooms, as in other drawing programs: the hand tool is no longer needed. A mouse wheel still zooms, and Shift with it moves the view sideways. Preferences › Drawing › Scrolling over the drawing makes scrolling always move the view, or always zoom, for a mouse or a trackpad that is taken for the other.
- Everything that comes with OpenCalque is simply there: the adjustable furniture (bed, table with chairs, shelving), the electrical symbols and the plan annotations are in the object library from the start, with nothing to install or switch on. They are no longer listed as extensions; Preferences › Extensions lists only those added from a file or a web catalog. The adjustable furniture installed before is replaced by the one that comes with the app.
- A view line shows more plainly what its view sees. Selected, the area it sees fades from its line to its far side, which is drawn solid; the line is marked Front, the far side Back with the depth, and the ends Left and Right, as they come out on the view (they were Start and End). Pointing at a view line, or at its view, shows that area lightly without selecting it.
- Typing the depth of an elevation in Properties keeps it on the wall it looks at: its line moves nearer or further. A section keeps its line where it cuts.
- Elevations and sections draw the furniture as it looks rather than as empty boxes: kitchen units with their doors, drawers and oven, the hob's glass and the sink's tap, fridges with their doors, wall cabinets, beds with their headboard, tables with their chairs, shelving with its shelves. Each is drawn from in front, from the side or from behind as it faces the view, so a bed against the next wall shows its side. Sofas, chairs, the desk, the washbasins, the bathtub and the radiator are drawn too; only the library's coffee table, toilets and shower tray are still boxes of their height.
- The hob and the sink are set in a unit, as elevations show them: an oven, drawers or doors under the hob (an oven unless "Below" says otherwise), doors or drawers under the sink, or nothing.
- The library's base unit, washing machine, single bed, wardrobe, sofa, armchair, chair and desk with its chair are now adjustable objects, which elevations draw; drawings that hold the old ones keep them.
- A radiator stands 15 cm off the floor in elevations, up to 75 cm, its valve on the pipe coming up at its end.

### Fixed
- The washing machine in the object library is drawn from above, as every other symbol is: its top, the drum under it dashed, the door and the knob standing out of its front. It was drawn from the front. It is an adjustable object now (above); washing machines already in a drawing keep their old look.
- The object library no longer offers the same bed and the same dining table twice: the library's double bed and dining table with six chairs are gone, for the adjustable Bed and Table with chairs, which draw them alike and can be resized. Drawings that hold them keep them.
- An elevation or a section draws nothing past the ends of its view line. A wall an end stops against, as at the corners of a room, was drawn cut through in its whole thickness beyond the end; it is now drawn only when the line goes into it, as far as it goes. A window or a cabinet that crosses an end is cut off there.
- Deleting or cutting a view together with its view line no longer fails with "Unknown node": the view goes with its line, as it does when the line is deleted alone. The same held for a switch and its link, or a group and an object inside it, selected together.

## 1.9.1 — 2026-11-16

### Fixed
- A point of a polyline dragged snaps to the foot of a perpendicular from the points on either side of it, as the end of a line does, and onto the way its sides already go, shown dashed; Shift holds it to those, or level, upright or at 45° with the points beside it. It used to find only the lines themselves, and Shift did nothing.

## 1.9.0 — 2026-11-11

### New
- Sockets, switches and wall lights of the Electrical symbols extension are fixed on the face of a wall: placed or dragged beside a wall, one goes on the face on that side, standing out of it, and slides along it; it then follows the wall when the wall is moved, turned, made shorter or thicker. Alt still places it freely. Each has a height above the floor, shown and typed in Properties, which starts at the usual one: 300 mm for a socket, 1100 for a switch, 1800 for a wall light. Sockets and switches placed before are left where they are until they are put on a wall again.
- Elevations and sections: views of the plan, drawn from it, so always up to date. A view is a cut along a line, seen from one side, looking as far as its depth: what the line crosses is drawn cut, what lies beyond it up to the depth is seen. An elevation is a view whose depth reaches the face of a wall: it follows that wall. The Elevation or section tool (`Shift+W`, with the room tools) makes both: point beside a wall, on the side to look from, click, then click where the view goes, for an elevation of its face, its line 1 m in front of it. The face lit, and shown, is the face as drawn: an inside face from corner to corner of the room, an outside one round to the outer corners. It is drawn from the plan, so it is always up to date: the face at the wall's height (or the page's, else 2.5 m), its doors and windows, the sockets, switches and wall lights on it at their heights, and the walls at the corners cut through. It follows the wall when the wall is moved, made thicker, longer or shorter. Windows have a sill height (900 mm unless changed), which is where an elevation draws them from.
- Sockets can be stacked one above the other: a socket's Arrangement is Side by side (as before) or Stacked. Stacked, it is one symbol on the plan with a half circle for each socket, and a column of plates in an elevation, the first at its height.
- What an elevation shows can be moved there: click a socket, a switch, a door or a window in the view and it is selected, its properties shown; drag it to slide it along the wall, and a socket or a switch up or down to change its height, which the status bar says as it goes. Shift keeps it to one way, Alt off the grid. What is selected on the plan is outlined in the views that show it.
- Elevations dimension the sockets and switches on their face by themselves: a chain along the floor from the corner, and the height of each beside it, but not those a wall in front hides entirely, which a click in the view does not take either. Dimensions can be turned off for a view in Properties.
- Views show what is between their line and their depth: a wall cabinet or a socket out in the room at its height, by its front, and the furniture and appliances as boxes of their width and height: beds, wardrobes, sofas, tables, kitchen units, fridges, washbasins. The bundled library's components say how tall they are; a component already in a drawing is given its height in Properties ("Height in elevations"). Clicked in the view, one is selected, and dragged there it moves along the wall.
- A window is dragged up and down in an elevation to change its sill height, which the status bar says as it goes.
- Views of rooms with no square corner draw what is in front over what is behind, all along: furniture behind a wall at an angle is hidden by it, and a wall seen past the corner of two others is drawn whole up to where it is cut, with no gap. Walls joined at a corner are drawn as one, with no line between them.
- Sections, with the same tool: a click away from walls starts a line that cuts the plan, the next click ends it, then a click puts the view down: the side of the line it is put on is the side it is seen from. The walls it crosses are drawn cut through, above and below the doors and windows it goes through; beyond them, the faces it sees up to its depth (6 m unless changed), the nearer hiding the further, with their doors, windows, sockets and furniture.
- A selected view or line shows on the plan the line, with arrows the way it looks, and dotted the area it sees up to its depth. Its corners are dragged to turn that area about the corner across from them and make it longer or shorter, a rectangle still keeping its depth; with Shift, a corner keeps its way and sets the length and depth instead: a far corner how far it sees and where it starts or ends, a corner on its line where the line is, its far side staying on the face. Its four edges are dragged across, as a wall’s faces are, taken anywhere along them (the edge under the pointer lights up): the far side sets the depth, snapping onto faces (brought onto a face, a section becomes an elevation of it, and taken off, an elevation a section); the line itself moves nearer or further, its far side staying; the sides at its ends make it start or end further along. The arrows at the ends of its line, labelled Start and End (as the left and right of the view are while it is selected), dragged along the line make the view show part of the face only; dragged well off it, they turn the line, and the view becomes a section.
- An elevation or section and the line it is taken from are now two things: the line on the plan, drawn there always as a section mark (dashes and dots, an arrow at each end the way it looks), and the view, which can be put on any page. Moving, copying or cutting a view leaves its line where it is: pasted, even on another page, it is still a view of that line, and a line can have several views. Copying a line with the walls around it gives a new line looking at the pasted walls, with views of its own. Removing a line removes its views. A view's properties say which line it is of, in a list where another can be picked; a line's give its ends and depth, and its corners, ends and depth are dragged on the plan.
- The walls in front of the face a view looks at are drawn plain grey: those its line crosses, and those in the way of what it sees, such as a wall at an angle across a room. "Show walls" in Properties turns them off, to see all of the face.
- A section at a slant to a wall, up to 30°, still looks at that wall: it is drawn white, with what is on it, as an elevation draws its face.
- Kitchen units and others go against walls as sockets do: the hob, the sink, the fridges, the washbasins, the bathtub, the radiator and the adjustable shelving, placed or dragged beside a wall, go with their back against its face, their middle under the pointer, all of them on the face (pushed towards a corner, they stop in it), and follow the wall when it changes. Far from walls they stand where they are put, as an island.
- Wall cabinets (meubles hauts) for the kitchen: hung on the wall above the worktop, they snap against it by their back as the units do, their height above the floor that of their underside (1450 mm unless changed). On the plan they are dashed and crossed, as what is above the cut is; in elevations their doors and handles are drawn at their height, dimensioned to their underside, and dragged up and down there. Width, depth, height and number of doors are set in Properties, and they are resized by their sides.
- The electrical symbols are all objects to set, always there with nothing to install (they can be turned off in Preferences › Extensions): sockets (also 32 A, TV and network), switches (one or two circuits, two-way), a dimmer, a push button, a consumer unit, an electric radiator, all fixed on walls at their usual heights and drawn in elevations; ceiling and pendant lights, a recessed spotlight, a light strip, a smoke detector, an extractor fan and a junction box. They take the place of the library of electrical components; drawings that hold those keep them.
- The height of a socket or a switch can be written beside it on the plan ("Height on plan" in Properties), as electrical plans do: h 0.30.
- A socket or a switch near a wall but not on its face is reported by the drawing check (for the assistant and the command line), and Properties says it is on no wall.
- Drawings with an elevation are saved in a new version of the format, which OpenCalque 1.8 and earlier refuse to open; drawings without one still open in them.
- A Circle tool (`C`, with the shapes): click the centre, then a point the circle goes through. A radius can be typed instead of the second click, or before the first, and a click then places the circle by its centre. Pointed at a line from the centre, the circle touches it.
- An Extend tool (`J`, beside Trim): click a line, a polyline or a wall near the end to carry on, and it runs straight on to the next thing in its way (a line, a rectangle, a grid line, the face of a wall; for a wall, the next wall). Click again to go on to the one after.
- A Fillet tool (`Shift+F`, beside Trim): click two lines, on the parts to keep, and they meet at their corner, each cut back or carried on to it. With a radius typed, the corner is rounded instead, by an arc touching both.
- Extension tracking: once the pointer has rested on the end of a line, a point near the way that line goes on past its end is taken on it, shown by a dashed magenta line, and where that way meets another line, or a point rested on lines up with it, the point stops there. Dragging the end of a line or a wall snaps it onto the way it already goes (Shift still holds it there).

### Improved
- Fields of lengths in Properties say their unit (mm, cm, m, in, ft), faint at the end of the box, and angles their degrees, so that a number is never read in the wrong unit. The unit is shown, not typed. Extensions written as data can mark a parameter as an angle (`"unit": "angle"`); the door's opening angle and the hatch's angle are.
- In the Structure list, an object on a locked layer shows a faint closed padlock, and its tooltip names the layer to unlock in the Layers panel. It used to show as unlocked while it could not be picked on the drawing.
- Trim also cuts a line where a grid line crosses it.

### Fixed
- A drawing saved under a name of its own takes that name: the title bar shows it, and exports (PDF, SVG, DXF, PNG, CSV) are named after it. A drawing started from the example, or new and untitled, kept its first name.

## 1.8.0 — 2026-11-09

### Improved
- Editing inside a group no longer hides the rest of the drawing: it stays on screen faded, and what is drawn or moved in the group snaps to it and lines up with it, but it cannot be selected. Preferences › Drawing chooses this for groups and for components each, between the rest of the drawing faded and the group or component alone; components still open alone unless that is changed.
- Preferences are laid out in titled sections, each setting on a line of its own with its name on the left and its control on the right, so names no longer break over several lines in longer languages. Settings turned on or off are switches.

## 1.7.0 — 2026-11-08

### New
- A Move tool (`Shift+E`, beside Rotate), as in CAD: click a point of the selection, such as a corner, a middle or its centre, then where that point goes. Both snap, so the point lands exactly on a point of something else. A length and an angle can be typed instead of the second click, the arrow keys hold the move level or upright, and the view can be panned with the middle button between the two clicks. Ctrl leaves a copy there and goes on for more. Walls joined to what moves stay joined, as when dragging.
- Points snap to the centre of a rectangle and of a closed shape, as they already did to that of a circle, and the mark says Centre.
- OpenCalque speaks Turkish: the interface, the objects and the bundled libraries. It follows a system set to Turkish, or is chosen in Preferences › General.
- Offset works on walls: it makes a wall like it beside it, of the same material, thickness and look, the distance measured between the two walls' lines. A curved wall gives one round the same centre. Doors and windows are not copied.

### Improved
- Searching ignores accents everywhere: the command list, the shortcuts, the components, the object library, so "electricite" finds "Électricité". In Turkish, i and ı find each other, and "içe" finds "İçe aktar".

### Fixed
- The third click of the Rotate tool snaps to what is drawn, and the selection then turns exactly onto that point. It used to snap to nothing there and keep to whole degrees, so a shape could not be lined up with a wall drawn at an odd angle.

## 1.6.0 — 2026-11-06

### New
- A Curved line tool, beside the line tool (`Shift+L`): a curve flows through the points as you click them. Curves used to be made by drawing a polyline and curving it afterwards, which still works.
- An Arc tool (`Shift+O`): click the two ends, then a point the arc goes through. Type a radius instead of the third click, or hold `Shift` for a half circle.
- Selecting by a box as in CAD: dragged to the right it takes what is wholly inside it, as before; dragged to the left, green and dashed, it takes everything it touches.
- An Offset tool (`Shift+X`), beside Trim: a parallel copy of a line, a polyline, a curve, a rectangle, a circle or an arc. Type a distance and click the side it goes on, or click the object and let the pointer set the distance, which stays for the next copies.

### Improved
- A drawing opens on the layer you were using when it was saved, rather than on the first one.
- Renaming the drawing at the top of the window happens where its name is, instead of the name jumping to the left of a wide field.

## 1.5.0 — 2026-11-06

### New
- AI agents can check their own work. After each edit, the assistant is told what it left wrong: a room that does not close and the wall end that may be why, a wall drawn twice, a door or window outside its wall, past its end or over another. It is told only of what the edit caused.
- The assistant can look at the drawing as it comes out, and measure it: room areas, wall lengths, doors and windows, rather than working them out. Providers that cannot be shown pictures are not offered the picture.
- An MCP server, so that agents such as Claude Code can work on the drawing open in the desktop app, where each edit can be undone. The installed app is the server: Preferences › AI turns it on, which it never is until you say so, and gives the command that connects Claude Code, with the path of your app. From a checkout, `opencalque mcp` also works on drawings on disk.
- The CLI has `check`, which lists what is wrong with a drawing, `quantities`, `png`, which draws a page as a picture, and `guide`, which prints how drawings are stored and edited, for an agent to read.

### Improved
- The Properties panel is easier to read and to reach into. Its sections fold under their headings and stay folded for whatever is selected next. Every object has a Name, showing what it is until it is given one. The Layer is picked from a list that shows the colour of each layer, and says Mixed when the selection is on several. A Status row locks and hides what is selected. X and Y, and width and height, share a row, and a lock beside the size keeps the proportions when one of them is typed.
- A room's name is now in the Name row at the top of its properties, like any other object's; what used to be its Name section is called Label.
- The command list puts the closest match first, so that Enter runs what you typed: a command named by your words comes before one that merely has a word starting like them. It finds what it found before.

### Fixed
- A locked object selected from the Structure panel can no longer be resized or turned by its handles on the drawing, which no longer show on it.
- `opencalque apply` moves the doors and windows of a wall with it, as the editor does: they used to stay where they were.
- In the desktop app, the preferences say that the key of a service is encrypted when it is, as it has been since 1.4.0, rather than saying it is not.

## 1.4.0 — 2026-11-05

### New
- Doors and windows follow their wall: a wall made longer or shorter by an end, turned, moved by its coordinates, cut by the trim tool, or changed by the assistant keeps its doors and windows in it, each at its distance from the end that stayed, turning with the wall, and held within it when it is made shorter than where they were. They used to stay where they were, out of the wall.
- Select similar (Ctrl+Shift+A, Edit menu, right-click): adds to the selection what a plan calls the same thing, the walls of the same material and thickness, the floors of the same material, the placements of the same component, the objects of the same model, the dimensions of the same style, and otherwise what is of the same type on the same layer with the same look. The Edit menu also selects all of the same type, all on the same layer, and all the walls or floors of the same material, so that walls are made alike by selecting them together.
- How far it is round a room: its properties say it beside its floor area, Show perimeter writes it under the area on the plan, and the table of rooms and the quantities exported as CSV have a Perimeter column, measured along the faces of its walls, doors included.
- Export as a PNG picture, 2000, 4000 or 8000 pixels on its longer side, to send a plan to someone who has nothing to open an SVG or a PDF with.

### Improved
- Faster on real plans. The drawing is no longer painted again each time the pointer moves, only what moves with it; while the view is panned, what was painted is moved and only what comes into sight is painted; hatches and cropped groups are painted with far less work; what is out of sight is left out. On a plan of 1 200 objects, on a slow computer, hovering, panning, zooming and selecting went from stuttering (up to 50 slow frames in a gesture) to smooth.
- In the bottom right corner of the drawing, a small square opens, when pointed at, into buttons that switch the grid, snapping to the grid, snapping to objects and temporary dimensions on and off, each lit while on, then zoom in and out, a zoom slider, the scale the drawing is seen at on screen read as a drawing scale (1:50), and zoom to fit. The px/m reading in the corner, and zoom to fit in the tool bar, are gone.
- Temporary dimensions are quieter: an object other than a wall, a door or a window is measured only to walls within 2 m of it, a length is never written over the object, its sizes or another length (it goes past the wall it reaches, or beside its line, or is left out), and they are drawn dashed, their length boxed only under the pointer, where a click opens it.
- The Paper tool is in the list of the shapes, with the line, the rectangle and the ellipse, rather than a button of its own.
- How a drawing writes its numbers belongs to the drawing: File › Drawing settings says whether its areas are in square metres or square feet (and its tables of quantities in metres or feet), and whether its numbers have a decimal point or comma. Every room, table of quantities and dimension in it follows, and so do the quantities exported as CSV; a room and a table no longer have a choice of their own, nor a dimension or a dimension style its own decimal mark. Changing a setting there brings into line what was placed before with a choice of its own, in one step to undo. A new drawing starts as the preferences say. The same window holds the project, client, address and author shown in title blocks, which were only reachable from a sheet.
- A floor of a material looks as its material does, as a wall does: it has no fill of its own to set over it, and choosing a material takes off a fill it was given before. Its look is changed in the Materials panel. A floor of no material keeps its fill. The eyedropper gives a wall or a room the material of the wall or room it is taken from.
- In the desktop app, the keys of the assistant's services (Claude, an OpenAI-compatible service) are kept encrypted by the system (the keychain on macOS, Windows' data protection, the keyring on Linux), no longer in plain text with the preferences; a key kept so before is moved there at start. Where the system cannot encrypt (Linux without a keyring), it stays where it was. The web app keeps them with its preferences, as before.
- Under the Material of a wall or a floor, the properties say that its colour and hatch are its material's, with a link to the Materials panel where they are changed.

### Fixed
- A distance typed into a temporary dimension is the distance read when the wall is selected again: a wall moved towards a wall joined to it, as the sides of a triangle are, turned that wall as it moved, and stopped short of the distance typed. It is now measured again and the move corrected until it is met.
- What is typed straight after placing a text or a note, or double-clicking the bubble of a grid line, goes into it: on a busy computer, the first letters could go to the shortcuts (the letters of "Note" are tools) before the box to type in had the focus.

## 1.3.0 — 2026-11-05

### New
- Keyboard shortcuts can be exported to a file and imported back, to take them to another computer or keep them through a reinstall: Export… and Import… in Preferences › Keyboard shortcuts, or from the command list (Ctrl+K). Importing replaces the shortcuts in use with those of the file (#6).
- Temporary dimensions, as in Revit: a selected wall shows how far each of its faces stands from the wall it faces, a door or window how far each of its sides is along its wall from the walls on either side (or the next opening), and any other object how far each side of it is from the nearest wall. Click a number, type another and press Enter: the wall, the door or the object moves there, the walls joined to a wall following it. View › Show temporary dimensions turns them off (#9).
- A trim tool (X, beside Split): pointing at a wall, a line or a polyline shows the stretch of it up to what crosses it, struck through, and a click takes it away. An end is cut back, a stretch in the middle leaves two parts, and a wall cut so ends against the line of the wall that crossed it (#9).
- Shift+Space flips: while drawing walls by a face, it puts them on the other side of the points clicked; while placing a door, it hinges it on its other side; on a selected wall drawn by a face, it moves the wall over to the other side of that face, its corners staying where they are; on a selected door, it changes its hinge (on a window, its side). It can be given another key in the command list (#9).
- The width and height of several objects selected can be typed, and for walls their size from axis to axis, shown beside it: what lies along the right side (or the bottom) moves, the walls running across get longer, keeping their thickness, and everything stays joined. Four walls round a room 6.7 m across outside are 6.5 m from axis to axis, and typing 7 m there makes the room 50 cm wider (#7).
- The material of the walls about to be drawn is chosen beforehand, in the bar above the tools or the wall tool's properties, beside the thickness (#9).
- A decimal mark of one's choice, in Preferences: with a point or a comma, or as the language writes numbers, as before. Numbers are shown with it, and the rooms, tables of quantities and dimensions placed afterwards are written with it; a dimension, or a dimension style, has its own choice in its properties.

### Fixed
- A room placed while working in feet or inches writes its area in square feet: it was always in square metres (#10). A room's properties choose between the two, and the decimal mark of its area, for several rooms at once; rooms already drawn keep square metres until changed so.
- Setting the scale of an imported plan said "e.g. 3.5 m", but a number typed alone was read in the unit of the preferences, so that 3.5 typed in millimetres made the plan a thousand times too small. The panel now says how far apart the two points are on the drawing, which unit a number alone is in, and gives its example in that unit.

## 1.2.0 — 2026-10-25

A change of the format that breaks with 1.0 on two points: what a component holds is no longer on a layer, and a placed component no longer has a stroke or fill of its own; and there are no wall types any more, each wall carrying what it is made of. Drawings made before are brought up to date as they open and look as they did, but for the rare cases listed under Improved. Scripts that set any of these are refused with a message saying what to do instead, and drawings saved by this version do not open in 1.0 and 1.1.

### New
- Grid lines, with the text tools (G): the axes of the building, drawn by two clicks, each with its letter or number in a circle at its start, its end or both. Each one drawn takes the next label (B after A, 2 after 1, AA after Z), set beforehand in the properties while the tool is in use; double-click a bubble to change its label in place. A label too long for the circle stretches it into a pill. They are drawn in dash and dot unless given another line; the circle and the label take the line's colour but are never dashed, and the label stays upright however the line is turned.
- A selected wall shows what its ends hold to: a filled dot where it is joined to another wall, which is outlined faintly (what follows when the corner moves), a struck-through dot where it touches a wall without being joined to it, and an orange dot where it stops a few millimetres short of another wall's end, as traced plans often do. Its properties say the same for each end, with Detach (the end is joined to no wall, though others end there, and no longer follows them), Join again, and Join them (the end is brought exactly onto the other).
- The Components panel lists, beside the components, the objects placed from the library with their settings (not doors, windows, stairs or a north arrow, which make the building or the drawing): two placed with the same settings are one entry, and two with different ones two (a radiator of 80 cm and one of 1.20 m), named by what tells them apart, each with how many there are. A click places one more as it is; its pencil selects them all to change them together; it can be gone through one by one, replaced by any other entry, component or object, and deleted. The table of objects placed counts them the same way, each drawn with its settings.
- The instances of one component can be made instances of another, where they are and as they are turned and scaled: all of them from the Components panel (Replace its instances with another component), or those selected from their properties (Component). Two components drawn twice over and used here and there so become one, and the tables count them together; the one left is placed nowhere, to be deleted.
- Going through the instances of a component one by one: the framed eye beside it in the Components panel, or a right-click on an instance, shows each in turn, on its page or in the group or component that holds it, selected and in the middle of the view. A bar over the canvas says which of how many it is, steps to the one before or after (Alt+← and Alt+→), selects at once those where the editing is, and Escape closes it.
- A table of quantities can show only the rows chosen (Rows shown: All or Chosen, then Yes or No for each thing it counts), its total adding up only those, and goes on in blocks side by side past a number of rows (Rows per block), each block with its headings: a long legend stays on its sheet.
- A table of quantities can be vectorized (right-click, or Object › Vectorize): what it shows becomes a group of lines and texts, its symbols included, to be edited or laid out by hand. It no longer follows the drawing.
- The table of objects placed draws each object beside its name, as it is drawn on the plan (a Symbol column): placed from the object library, it is a legend of the plan that keeps up with it.
- A radiator in the object library, under Heating: placed against a wall by its back, made longer or deeper by its sides with its sections keeping their width, and its valve at the end chosen.
- Materials: a Materials panel lists what the drawing is built of (concrete, brick, insulation, plaster, a floor finish), one to a row, with a swatch of its colour and hatch that a click changes. A wall's properties, or a room's for its floor, pick one of them from a list showing each with its swatch, with a box to find one by name and a + to make a new one; "Add common materials", in the panel, brings a dozen usual ones, drawn as plans usually draw them. First in the panel is Default, what walls are made of until given another: change its fill or hatch and every wall of no material follows. It cannot be deleted, and the walls of a material deleted become of it.
- Walls of materials: a wall is drawn in the colour and hatch of its material, which is its fill (a wall has no fill of its own to set any more), and walls of one material that meet are drawn as one, while a line is drawn between walls of different materials that touch. A wall built of several materials, brick lined with insulation and plaster, is drawn as several walls side by side, each of one material and its own thickness: draw them by the face they share (the reference line) so that they stay flush. A door or window set in one of them goes through those laid against it, and a lining drawn from the corner of a room ends square against the other wall of the corner rather than being joined to it, as does a lining drawn up to a wall that stops against the wall it lines. The zigzag of an insulation runs along its wall from one face to the other. Select several walls to give them one material at once.
- Tables of quantities, placed from the object library (Drawing › Tables of quantities): the objects placed, floor areas by material, the rooms, the walls by material and thickness, the doors and windows. A table counts what is on its page and changes with it; what it counts, its columns and the words over them are set in its properties, and it is written in the language and with the decimal mark of whoever placed it.
- A room's floor may be of a material, whose colour and pattern it takes and under whose name it is counted.
- The quantities exported as CSV also give the material of each wall, and list the floors and the walls by material, and the objects placed.
- A Components panel, a tab beside Layers and Pages, lists the components of the drawing, one per line or as pictures side by side, with how many times each is placed and a search by name. Click one and then click on the drawing to place it, or drag it there; double-click its name to rename it. Selecting a placement highlights its component.
- A component placed nowhere is shown faint, and those can all be deleted at once, from the panel's ··· menu or with Delete unused components (Ctrl+K).
- Deleting a component asks first, saying how many placements go with it.

### Fixed
- A hatch no longer looks finer on a short wall than on a long one of the same material: a spacing too fine for a shape used to be widened shape by shape, by as much as it took. Each pattern now has a finest spacing (4 cm for dots, 5 mm for lines), the same for every shape, which the Spacing field shows; only a shape of hundreds of square metres has it widened.
- A point dragged level or upright with another (with Shift, an arrow key, or lined up with a point the pointer rested on) lands exactly level or upright with it, however many decimals that point has, as those of a traced plan do: it used to be a few ten-thousandths of a millimetre off, enough for a wall to be "not quite level: 0° off". The note now shows only for a real difference, with as many decimals as it takes, and Straighten makes a wall exactly level.
- Two walls making an L whose outer faces run on from one another no longer give one of them an outline running out under the other and back: its selection showed a line under the other wall, its hatch could spill there, and the exports drew that stretch of the corner twice.
- Where a wall crosses or overlaps a wall of another material, the one in front in the Structure panel is drawn in front, its hatch and its outline over the other, on screen and in the exports. The hatch of the wall behind used to show through it, and neither wall's outline was drawn where they overlapped.
- The line between walls of different materials was left out where one wall's face was a little off the other's, by a fraction of a millimetre or a slight lean, as in a plan traced by hand: it is drawn wherever the faces are within 5 mm and 1° of each other.
- Dissociating a component, ungrouping, and bringing forward or sending backward no longer fail where objects side by side in the stacking order share a place in it, which drawings can hold (objects placed one after the other, an older file).
- A component picked in the object library and not put down (Esc) no longer stays in the drawing: it comes in with its first placement, which one Ctrl+Z takes back whole.
- A component opened to be edited from the Components panel or the object library fills the view, in its middle, and leaving it brings back the drawing as it was on screen, as what is on every sheet already did.
- The left column opens wide enough for its three tabs, Layers, Pages and Components, in every language: Components was left behind the ··· in German, Spanish and Japanese, and on Linux.
- Panels keep their width and the drawing takes the difference: the line between two columns side by side resizes the outer one without widening the other, and a panel closed leaves its room to the drawing rather than making every column as wide as the others.

### Improved
- The save dialog shows the type of the file being saved, OpenCalque (*.opencalque) for a drawing or PDF, SVG, DXF or CSV for an export, and adds its extension to a name typed without one (#3).
- The length of a wall or a line can be typed in its properties, where it was only shown: it grows or shrinks in its own direction from its start (from its end when only its start is free), the walls joined at the end that moves following it, and a curved wall keeps its shape (#4).
- With several objects selected, the properties show how wide and high they stand together, as the box drawn round them (#4).
- In the Properties panel, what is yes or no (a column of a table shown, the total row, the title block of a sheet, the line between two walls at a corner, a setting of an object or a modifier) is chosen between two tabs, Yes and No, in place of a checkbox.
- Tables of quantities count the rooms, walls, doors and windows inside the components placed on their page too, once for each placement and at the size it is drawn: a building whose floors are drawn as components, placed on a page, is measured there. A new table of walls heads its area "Face area", upright, so that it is never read as a floor's.
- The lines of walls are drawn on their faces, centred, as every other line is. They used to be drawn just outside the walls, so that something set against a wall (a basin, a rectangle, the edge of a floor) showed half a line off it, and the line between walls of two materials stepped where it met their outline. Drawings look the same, but their SVG and PDF exports are written differently for walls.
- A wall or a line shows its angle in its properties, to a thousandth of a degree, and says when it is nearly but not quite level or upright, as walls traced by hand often are, with a Straighten button beside. Typing an angle, or dragging it with Alt by whole degrees, turns it about its start, its length kept and the walls meeting its other end following; about its end when only its start is free, so that the walls meeting it stay put.
- The line across the end of a wall can be dragged where it meets another wall too, when that line is drawn, as at the step between a thick wall and a thinner one carrying on from it: the step moves along the walls, one getting longer and the other shorter, and they stay joined.
- A point being drawn or dragged (a corner, the end of a wall or a line) lines up with points the pointer rested on a moment, marked by a small cross: upright from one and level with another, it goes where the two lines cross, with a guide to each; upright or level with one, along it. The start of the line being drawn counts too, so a line comes level or upright with where it starts. Only those points: lining up with every point of a plan would happen almost anywhere.
- Shift on the end of a wall or a line, or on a corner, being dragged holds it to its own line as before, or to a level, upright or 45° line through its other end, whichever the pointer is nearer: a slanting wall is made level by dragging its end with Shift.
- A wall that stops against the side of another is cut along that side, wherever its line ends in the other wall: at an angle it now lies flat against it, with no gap left beside it. Drawings made before look the same, but their SVG and DXF exports are written a little differently where walls stop against others. Between walls of two materials, the order of the Structure panel decides: a wall over the other in the list keeps its length and is drawn over it (a brick pillar over an insulation), one under it is cut along its face. A wall just drawn is on top: send it under with [ for it to stop against the face.
- Changing a wall's reference line leaves the wall where it is: its line, and its corners, go onto the face or middle chosen, the walls joined there following, and a thickness given afterwards grows away from it. It used to keep the line where it was and move the wall across it.
- Wall types are gone, with their panel: a wall carries its own material, thickness, height and look, and walls are made alike by selecting them together. In a drawing made before, each wall type becomes a material of the same name, with its fill and hatch, which its walls are made of: they look as they did, change with the material in the Materials panel, and are counted under its name in the tables and the CSV. Each wall is given the rest of what its type gave it (its thickness, height and outline), so it measures as it did. The layers of a type, drawn as lines inside its walls, are let go: those lines are no longer drawn, and a wall of several materials is drawn as several walls. Where a wall of a type meets a wall of another type or of none, a line is now drawn between them, as between any two materials. The CSV export has no table of wall types.
- Removing a shared colour leaves the dimension styles and materials that used it in the colour they had, as it already did for objects and layers.
- The object library holds what can be brought in, and the Components panel what the drawing holds: the library no longer has an "In this drawing" section. Each time a component is taken from the library, or from a drawing on this computer, it comes in as a component of its own, numbered after one of the same name (Socket, Socket 2), rather than sometimes the copy already there and sometimes a new one; clicking several times on the drawing after taking it places that same one. To place more of one already there, take it from the Components panel.
- Words that keep things apart. The window that lists everything that can be placed is the Object library: it holds components, which you draw and edit from inside, and parametric objects, drawn from their sizes and options, which the properties now call so. Object › Create component is Object › Make into a component, since the selection is replaced by a placement of the new component.
- Vectorize turns a parametric object into a group of the shapes it draws, in its place, instead of a component: edit them at once, and make them into a component afterwards if it is to be reused. The white that hid what lay under the object comes along as a group of its own, White background, which can be deleted.
- What a component holds is on no layer: a component takes the layer of each place it is put, which decides whether it shows, whether it can be picked and the colour of what it leaves uncoloured. Making a component takes its shapes off their layers and puts it on theirs, ungrouping one puts its shapes on its layer, and the Layer field is gone from what is inside a component. Hiding a layer no longer hides part of a component placed on another layer. In a drawing made before, what was hidden or locked with its layer stays so, and what took its layer's colour (lines, shapes, texts, walls, rooms, dimensions) keeps that colour as its own, except where every placement of the component is on that same layer and still gives it. A parametric object inside a component takes the colour of the placement's layer instead.
- A placed component has no stroke or fill of its own any more, nor the button that took them off. In a drawing made before, a placement given one is turned into a placement of a copy of its component, named after it with a number, which carries that look. Three things can look slightly different: a hatch given to a placement starts from the component rather than the drawing, a component placed inside another on a layer of another colour takes the colour of the outer one, and a styled component inside another styled one keeps its own dashes.

## 1.1.0 — 2026-10-18

The desktop app now updates itself. Anyone on 1.0.0 downloads this version by hand once; from here on, new versions come by themselves.

### New
- The Windows setup and the Linux AppImage update themselves: a new version is downloaded in the background and installed when the app closes, and the menu bar offers to restart into it. On macOS and with the portable Windows app, the menu bar says when a new version is out and opens its page. Preferences › General turns the check at start off, and Preferences › Check for a new version… asks at any time.
- Every fill is chosen in one window, with a tab for no fill, a solid colour and a hatch; a hatch's colour, opacity, weight, spacing and angle are set there, with a preview. The same window serves shapes, walls, wall types, the floors of rooms and the bar above the tools.
- A picture copied in another program (a screenshot, an image copied in a browser) is pasted with Ctrl+V as a picture: on top of the drawing where you are looking, at the size it had on screen, its transparency kept.

### Improved
- The bar above the tools gives the next shapes the colour of their lines, shown as the layer's until another is chosen, and gives closed shapes a fill; line weights and kinds of line are set afterwards, in the properties. The eyedropper, with nothing selected, takes both from an object.
- Pictures are drawn where they are in the stacking order: a plan to trace stays under the floors and walls drawn over it, and a picture brought forward goes over them.
- A loading screen shows the logo while the app starts, instead of a blank window.

### Fixed
- A shape inside a component looks the same while the component is edited as where it is placed: left unfilled it is white in both, as its Fill field now says, and given no fill it stays see-through. A see-through group inside a component stays see-through where it is placed.
- In the bar above the tools, the line and fill windows open at the first click when going from one to the other, and the tabs of the fill window keep their names on one line.

## 1.0.0 — 2026-10-15

The first stable version of OpenCalque. From this version on, a drawing stays readable by every later version: what a newer version adds is kept when an older one opens and saves it, and a drawing an older version cannot read is refused with a message rather than half-read and saved back. This is what changed since 0.8.5; the notes of the release candidates, 1.0.0-rc.1 to rc.4, give the details.

### New
- The interface in Korean, chosen under Preferences › Language or followed from the system, with the component library, doors, windows and stairs named in Korean too. Korean text in an exported PDF prints in a Korean font that ships with the app.
- Unsaved work survives a crash: a moment after each change the drawing is copied aside, and the next start offers it back in the welcome window. The desktop app also keeps a copy of each drawing as it was before it first writes over it (File › Show backups of drawings), and saves by writing beside the file and then putting it in place, so a crash while saving never leaves a half-written file.
- A drawing written by hand or by a script that refers to something missing opens with the problem put right and a note saying so, instead of being refused or refusing every change.
- A wall can be drawn by one of its faces and keep it, so that walls of different thicknesses stay flush inside; made thicker or thinner from one side by dragging that face; and made longer or shorter by the line across its free end. Joined walls stay joined, walls that stop against it keep reaching it, and its doors and windows stay in its middle.
- Things are resized by their sides on the plan, the side opposite staying put: rectangles and ellipses, placed components (stretched one way, and given their proportions back from their properties), stairs in whole steps, the adjustable table, bed and shelving, and doors and windows by either of their ends.
- Washbasins of one or two bowls, a bathtub, a hob, a sink, a fridge and an American fridge are parametric objects whose bowls, zones and rims keep their size as they are resized; a corner sofa takes a seat for about every 65 cm of its sides; the bathroom library has a wall-hung toilet, and windows can have triple glazing. Those placed from a library before stay as they were.
- A parametric object can be vectorized into a component of the shapes it draws, and a component ungrouped back into objects of the drawing.
- The assistant knows what is selected: a label above the message box says what will be sent, and a click on its × leaves it out of one message.
- Colours can follow the colour of the layer and can be see-through; the colour window has an eyedropper; a group can be made see-through as a whole.
- Dimension styles, shared by the dimensions drawn in them; and the text of a vertical dimension can read from bottom to top, as ISO 129 asks, or from top to bottom.
- Paste in place (Ctrl+Shift+V). Inside a group or a component, the top-left corner of the drawing shows the way there from the page, each place on it one click back out, and the places just left one click back in.
- A card of the component library can be dragged onto the drawing, and is put down where the button is let go.
- On macOS, a drawing double-clicked in the Finder, or dropped on the app in the Dock, opens in the app.

### Improved
- Large drawings are much faster: a DXF of twenty thousand lines is imported in a fraction of a second instead of forty seconds, a plan of two thousand walls redraws in a few hundredths of a second while it is dragged, and the Structure panel lists any number of objects.
- Rooms are found from the walls as they are drawn: a room closes exactly when its walls touch, its floor runs along their faces, and it no longer depends on the order the walls were drawn in or which way round. A room's floor takes a colour and a pattern directly, and a selected room shows only its outline.
- The component library is larger, with its sections down its left side, the furniture listed by room, and every section searched at once; it opens on the section looked at last, adds a whole section at once, and its furniture and fittings are drawn in detail as seen from above.
- Paste puts things where you are looking, on top of what is there; something cut out of a component and pasted on the page lands where the component drew it.
- The points of dimensions, measurements and angles snap to what is drawn, never to the grid. With Shift a wall, a line or a dimension keeps to its direction and still stops on the lines it crosses and comes level with what is pointed at; something moved lines up with what is inside groups.
- The properties panel is lighter: arranging is in the toolbar's Arrange menu, renaming in the Structure panel, an angle typed turns an object about its middle, and line weights are six pen sizes shown with a sample.
- The Structure panel shows what is picked on the drawing, and its rows are dragged into and out of groups.
- The panels' tabs are quieter; a row of tabs too narrow for them all shows those that fit whole and lists the others behind a "···"; dragging a panel by its tab is steadier.
- The right-click menu shows only what applies to what was clicked.
- The assistant is told more precisely how drawings work and which properties it wrote mean nothing, can read chosen objects in large drawings, and offers Claude Haiku 5.5.
- The desktop app asks once before the assistant reaches an AI service that is not on this computer, its window can no longer be sent to another page, and the installed program can no longer be started as a plain Node program.
- The command line: new refuses to replace a file without --force, validate lists what opening a file would put right, apply warns about properties the format does not know, and --version prints the version.

### Fixed
- A drawing with a wall whose wall type was missing refused every change; copying a wall with a wall type, or a dimension with a style, into another drawing failed.
- An order such as "top", written by the assistant or a script, stopped anything more from being added to that page.
- A stair or a window given a huge number of steps or panes, or an extension object repeated a huge number of times, froze the app.
- Ctrl+X followed quickly by Esc cut nothing, and something pasted could go back under what had been drawn after it.
- What is stacked under the walls in the Structure panel was drawn over them.
- Ctrl+Z and the other shortcuts did nothing right after a slider was dragged or a box ticked in the properties panel.
- A component taken from the library is always the library's own: one placed before and changed in the drawing since stays as it is, and the library's comes in beside it.
- Drawings exported from the command line (as SVG, PDF or DXF) show the adjustable furniture, the plan annotations and the electrical symbols of the extensions that ship with the app, where they showed a placeholder box.

## 1.0.0-rc.4 — 2026-10-15

### New
- A wall is made longer or shorter by the line across its free end: select it and drag that line, and the end goes along the wall, which keeps its direction, the other end staying where it is. Its length is written as it changes. The point at the end still moves it anywhere, as before.
- A group can be made see-through: Opacity, under Appearance in its properties, fades everything in it, from 0 to 100 %, on top of the opacity of each thing (a group inside it fades again). The drawing follows the slider as it moves, a drag of it is one step to undo, and SVG and PDF exports keep it. A picture's opacity is set with the same slider.
- The kitchen's hob, sink and fridge are parametric objects, made wider or deeper by pulling their sides on the plan. The hob keeps the size of its zones: four on 60 cm, five from 75 cm, as on hobs of 80 and 90 cm, two one behind the other on a narrow one. The sink is a bowl alone, 80 cm wide, or two bowls, with a ribbed draining board on the left or the right if wanted; its bowls keep their size. Beside the fridge is an American fridge with two doors (910 × 730). Their width, depth, bowls, draining board and doors are also in their properties. A sink unit, a hob or a fridge placed from the library before stays as it was.
- A corner sofa, in the living room: its backs go along two walls, its corner on the left or the right, and pulling its sides makes it longer, each side taking a seat for about every 65 cm, with its back cushion. Its length, the length of its return and its depth are also in its properties.

### Improved
- Inside a group or a component, the top-left corner of the drawing shows the way there from the page (Page 1 › Kitchen › Sink), each place with its icon from the Structure panel, instead of a coloured bar in the middle naming only where you are. It grows to the right as you go further in, so nothing already shown moves. A click on any place along it goes straight back out to it, with what was gone into selected and the drawing where it was on screen; a long way folds its middle into a list. The places you came out of stay after it, faint, even back on the page: a click on one goes straight back in, as far down as you were, the drawing where it was then. They go when you go into something else, change page, or press Esc on the page with nothing selected. Esc goes out one step: from a component to where its placement is, a group or another component, no longer straight to the page. There is no Done button any more: every place on the way is one click out. What the red and green axes are in a component is said in the hints.
- The component library lists the furniture by room: Living room, Dining room, Bedroom and Office, each with the adjustable pieces that belong there (the table with chairs in the dining room, the bed in the bedroom). "Add all of these" copies what a section shows into the drawing at once.
- The component library is larger and lists its sections down its left side, under Rooms, Building and Drawing, each with how many things it holds, rather than as a row of buttons over the pictures: there is room for more sections and for more pictures at once. A search looks through every section, wherever the library was, each section counting what it found, and the library comes back to its section when the search is cleared. Each card is one picture with its name and its size on one line, the size of an adjustable object in the unit you work in; what else there is to know is in its tooltip. At the foot of the list, "From a file…" copies the components of another drawing into yours, then shows them under "In this drawing", and "From the web…" takes the address of a web catalog; the line of hints and buttons under the pictures is gone, "Add all of these" being beside the name of the section it adds. The window closes from the cross in its corner, as with Escape or a click beside it. In a narrow window the sections are a list to pick from, beside the search.
- The bathtub is a parametric object, like the washbasins: pulling its sides on the plan makes it longer or wider while its rim keeps its thickness and its drain its size, near its end. Its length, width and rim are also in its properties. A bathtub placed from the library before stays as it was.
- The component library opens on the section looked at last (Bathroom, Furniture…), even after the app was closed, instead of on All every time. It opens on All when that section has nothing to show, as "In this drawing" in a drawing with no component of its own.
- The furniture and fittings of the component library are drawn in detail, as seen from above: the desk's chair is an office chair with its backrest, armrests and casters (it was a circle), the chairs have a curved backrest, the sofa and armchair their arms and cushions, the beds their pillows and a turned-back duvet, the wardrobe its rail and hangers, the toilets their seat and cistern, the shower tray its slopes, the washing machine its drum and controls. The adjustable table and bed, the washbasins and the bathtub are drawn the same way. Their outlines are rounded where the real thing is, and what lies within them is in thin lines. A drawing that already holds one keeps the one it has.
- Shapes in an extension written as data can have rounded corners: a `path` with a `radius`.

### Fixed
- With Shift held, a wall, a line or a polyline being drawn keeps to its direction (level, upright or at 45°) and still lines up with what is around it: its end stops on a wall or a line it crosses near the pointer (the middle of a wall or one of its faces, the lines of a traced plan, the side of a shape), and comes level with a corner or an end pointed at elsewhere, a dotted line showing which. Before, Shift took it off everything and only went by the grid. Holding a direction with an arrow key stops on these lines too, not only on walls.
- What is stacked under the walls in the Structure panel is drawn under them, on the screen and in exports. Before, walls were always drawn first, so a shape placed beneath them came on top: seen from outside a component, a dashed boundary along a wall's face hid that face, the white a placed component puts inside its shapes covering the wall's line. Whatever is stacked over a wall, or between two walls, is drawn over the walls as before.
- Ctrl+Z and the other shortcuts work again right after a slider was dragged or a box ticked in the properties panel; the field kept them, as a text field does.
- Clicking the wall-hung toilet in the component library could place a double washbasin instead, in a drawing that had taken one from the library while 1.0.0-rc.3 was being made. The toilet now has a place of its own in the library. In a drawing that already holds it from 1.0.0-rc.3, placing it from the library again adds a second copy of it, drawn the same.

## 1.0.0-rc.3 — 2026-10-14

### New
- The washbasin is now a parametric object, beside a new double washbasin: pulling its sides on the plan makes its counter longer or deeper, and its bowls and taps keep their size, each bowl in the middle of its share of the counter. Its depth and number of bowls are also in its properties. A washbasin placed from the library before stays as it was.
- The bathroom library has a wall-hung toilet (360 × 540), with a straight back and a rounded front.
- A placed component, a bathtub from the library for instance, is stretched on the plan by a frame like a rectangle's: a side makes it wider or taller, the side opposite staying put, a corner both, Shift keeping its proportions, and the knob above still turns it. Its sizes are written beside it as it changes, and "Back to its own proportions" in its properties undoes the stretch. Ungrouped, a stretched component gives the shapes it draws, in a group.
- A parametric object can be vectorized into a component (Object › Vectorize into a component, or Vectorize in the right-click menu): the shapes it draws become a component of the drawing, placed where it was, to be edited one by one. A door or window made so no longer cuts its wall.
- Stairs are resized on the plan, by a frame like a rectangle's: pulling the top of a straight stair adds or takes away whole steps, its foot staying where it is, and pulling its side makes it wider. An L-shaped stair lengthens its first flight by its top and its second by its side; a U-shaped one adds a step to both flights, and widens the gap between them by its side; a spiral stays round. Its length and width are written beside it as it changes, and the knob above still turns it.
- The adjustable table, bed and shelving are resized on the plan by their sides and corners, like a rectangle: their length and width change and they are drawn again at that size (a bed takes a second pillow once wide enough), while the knob above still turns them. An extension written as data can say which of its lengths are its width and height to be resized the same way. An extension that ships with the app and was installed before is brought up to date by itself.
- In the Structure panel, a row dropped on the middle of a group's row goes into the group, which opens to show it; dropped above or below a row inside a group, it goes there; and a row inside a group, dropped among the rows of the page, comes out of it.
- Windows can have triple glazing, beside single and double. In German, Chinese and Japanese, single and double glazing were called by the words for a door of one or two leaves; they now have their own.
- A door or a window is made wider or narrower by dragging either of its ends along its wall: the other end stays where it is, and the width is written beside it as it changes. It no longer has a box around it that scaled the whole of it, frame and sill included. An extension's own objects can say which of their lengths is stretched this way.
- A wall can be drawn by one of its faces and keep it: the points clicked with the wall tool, when the bar above says "along the left face" or "along the right face", are the wall's corners on that face, instead of being turned into corners on its middle line. Walls of different thicknesses drawn by their inner face stay flush inside, the step showing outside, and making a wall thicker, by its field, its wall type or its other face, makes it grow outwards without moving anything else. The Properties panel shows a wall's Reference line (its left face, its middle or its right face) and changes it: the corners stay where they are and the wall moves to the other side of them, with its doors and windows; pointing at a face there shows it on the drawing. Drawings from before keep their walls as they were, on their middle lines.
- A wall gets thicker or thinner from one side: select it and drag one of its long faces. That face follows the pointer and the other stays where it is, so a wall can grow outwards without taking room from the rooms inside. The walls joined to it stay joined, walls that stop against it keep reaching it, and its doors and windows stay in its middle. The thickness is written beside the face as it changes; Ctrl (⌘ on a Mac) moves both faces at once, and Alt ignores snapping, as it does everywhere. A wall that carries straight on from the one made thicker is left where it is, the two then butting against each other, rather than turned a little. The face lights up along its whole length as it is drawn, to the corners at its ends, before it is dragged. Zoom in on a wall drawn too thin to grab a face.

### Improved
- The Structure panel lists every object again, however many, with no "Show more": only the rows in sight are drawn, so twenty thousand scroll like twenty.
- What is selected on the drawing is shown in the Structure panel: its row is scrolled to, however far down. Picking in the list itself does not move it.
- The angle typed in the properties panel turns an object about its middle, as the knob above it does. A rectangle swung about its corner and a component about its insertion point, which could be far from what it draws.
- The properties panel is lighter. The Mirror box is gone: it could only say left to right, so a thing mirrored top to bottom showed as mirrored and turned 180°; Shift+H and Shift+V, and the list beside the Rotate tool, mirror either way. The stacking order buttons and the align and spacing buttons moved to the toolbar's Arrange menu, which now opens with one object selected. The Name field is gone too: things are renamed in the Structure panel by double-clicking their row, except a room and a paper, whose name is drawn and keeps its field.
- A selected room no longer shows corners to scale it by and a knob to turn it by, which did nothing a room could use: it follows its walls, and only its name is moved, by dragging it. Clicking the floor of a selected room no longer takes hold of it either. Nor is it shown with a rectangle around it any more, which stood out from its outline for a room that is not a rectangle (under an arch, with a slanted wall): only its outline is lit.
- A room's properties come in two sections: Name, with the name, where it is written, its Text size, its Text colour and whether the area shows; and Floor, with its colour and now a pattern (tiles, planks, lines) chosen there directly, as for any filled shape, instead of through a Hatch modifier.
- The colour window says "Colour of the layer" without the layer's name, which the Layer field just above already shows.
- The component library lists parametric objects among the components of their kind, with a small badge in the corner of their card, instead of in a group of their own: the adjustable table with the furniture, sockets with the electrical symbols, doors, windows and stairs under Architecture, the north arrow and scale bar under Annotation.
- The right-click menu no longer says "selection" at every line: it is what was clicked that it acts on. It offers Zoom to it, Duplicate, Delete, Group together and Create a component; the menu bar and the command palette keep their full names. It no longer offers turning and mirroring, which are in the toolbar beside the Rotate tool, in the Object menu and on Shift+R, Shift+H and Shift+V.
- Line weights are six pen sizes, from 0.13 to 0.7 mm, each shown with a sample of its thickness beside its number, in the field and in the list. A weight of 1 or 1.4 mm already in a drawing stays as it is, and is still listed where it is used.

### Fixed
- Rooms are found from the walls as they are drawn: a room is the space its walls leave, its floor running along their faces. It closes exactly when its walls touch on the drawing, even at a corner drawn a few millimetres short, and it no longer depends on the order the walls were drawn in or which way round: before, two plans drawn alike could get different rooms, rooms whose walls touched all round could stay open, and floors could slant, go into a wall, or leak into the next room, around walls of different thicknesses that meet or butt, or a thick wall that stops close to the end of a thin one. A wall standing in a room, or a free-standing column, is no longer counted in its area. A plan's rooms are now checked against hundreds of plans drawn at random with each test run.
- Changing the colour of a room's name no longer draws an outline round its floor in that colour.
- Something moved lines up with the walls and shapes inside a group, not only with the box around the whole group: a washbasin dragged towards a wall of a plan whose walls are grouped now comes against its face.

## 1.0.0-rc.2 — 2026-10-14

### New
- Any colour can follow the layer: the colour window offers "Colour of the layer", for a fill, a text, a pattern, as a stroke without a colour of its own already does. Change the layer's colour and they all follow.
- An eyedropper in the colour window takes a colour from anywhere on the screen (in Chrome, Edge and the desktop app).
- Colours can be see-through: the colour window has an opacity slider under the hue, and its code takes two more digits for it (`#e5484d80` is half see-through). A shared colour can have one too, and the SVG and PDF exports keep it.
- Paste in place (Ctrl+Shift+V, and in the right-click menu): pasted exactly where it was copied from, to put the same thing at the same place on another page.

### Improved
- A rectangle or an ellipse is resized as a box: the middle of a side changes one size, a corner both (Shift keeps the proportions), the opposite side staying put, and the knob above turns it. A turned rectangle keeps this frame; its corners were points to drag before, and it lost them once turned.
- Something taken out of a component (double-click the component, cut what is inside, Esc, paste) lands on the page where the component drew it, turned, mirrored and sized as it was seen; and something copied on the page and pasted into a component opened from one of its placements lands where it was seen too.
- The colour window shows one row of recent colours, the last eight, instead of two, and unlinking from a shared colour is a button beside the eyedropper (its tooltip says what it does) rather than a row of its own: the ticked shared colour already shows the link.
- A shared colour is changed in the app's own colour window, with the recent colours, the eyedropper and the opacity, instead of the system's colour picker. Swatches show a see-through colour over a checkerboard.
- The Structure panel lists the first 300 objects and shows the rest on demand: after importing a large DXF, it took several seconds to list every line, and again after each change.
- Paste puts things where you are looking. A cut thing comes back exactly where it was; a copy goes beside its original when that is in view, and each further paste beside the last instead of on top of it; otherwise it lands in the middle of the view. Paste from the right-click menu puts it where you clicked.
- A placed component takes the colour of its layer for what the component itself leaves uncoloured, as blocks do in CAD programs: put furniture on a grey "Existing" layer and it is grey. It no longer offers a stroke and a fill of its own, which repainted the whole component and hid the changes made to it; one that has them from before keeps them, with a button to take them off. The eyedropper leaves components alone.
- The points of a dimension, and those of the measure and angle tools, snap to what is drawn (ends, corners, middles, crossings, the lines themselves) but no longer to the grid: a grid point near a corner gave a length that was not the drawing's, with nothing to show it. Holding Shift keeps the direction to 45° steps, and the point then stops on the drawn line the direction crosses near the pointer (the face of a wall, the side of a rectangle), or comes level with a corner pointed at elsewhere. The dimension line is still placed by grid steps.

### Fixed
- Ctrl+X followed quickly by Esc cut nothing: the selection was let go before the cut took it away, which made it a copy (and kept Esc from leaving a component).
- Something cut or copied, then pasted, took back its old place in the stacking order, often under what had been drawn after it: it now goes on top, as anything new does, keeping the order it had among the other things pasted with it.
- In the colour window, the first press on the slider or the colour area right after typing a code was lost: the code was saved again over it.
- Colour fields in the properties panel were cut to a few letters ("du ca…"): they take the width of the panel.
- A layer with no colour of its own showed a black swatch, as if it were black: it shows an empty, crossed-out one, and its tooltip says what the layer's colour does.
- A colour defined by a dimension style (its line, its text, its extension lines) could not be seen or chosen: once ticked, its row stayed empty.
- In the narrow panels at the side, the values of a dimension style or a wall type go under their names, whole, instead of being cut to a few letters ("Sans empatt…").

## 1.0.0-rc.1 — 2026-10-13

The release candidate for 1.0. From this version on, drawings are kept readable: what a newer version adds is kept by older ones, and nothing they cannot read is half-read and saved back.

### New
- The assistant knows what you have selected. A label above the message box says what will be sent ("Wall", "3 objects selected", "A wall corner"); the assistant gets those objects in full with what they measure (a wall's length, a room's area, where they lie), so "make this thicker" or "put these on a new layer" mean what you point at. Click the × on the label to leave the selection out of one message.
- Unsaved work survives a crash: a moment after each change the drawing is copied aside, and if the window stops without closing, the next start offers it back in the welcome window.
- The desktop app keeps a copy of each drawing as it was before the app first writes over it, in a backups folder (File › Show backups of drawings), the newest thirty.
- On macOS, a drawing double-clicked in the Finder, or dropped on the app in the Dock, opens in the app.
- A component can be ungrouped (Ctrl+Shift+G, or Ungroup in the right-click menu): it becomes objects of the drawing, where it was and as it was turned, mirrored and sized, that editing the component no longer changes.
- Dimension styles, as there are wall types: a style defines what is ticked in the new Dimension styles panel (ends, text, unit, colours…), the dimensions in it follow when it changes, and one can still differ from it where it sets a value of its own. Give a style to dimensions in their properties, or to the dimension tool for the next ones; "New style from this dimension…" makes one from how a dimension looks. Deleting a style leaves its dimensions looking the same.
- The text of a vertical dimension can read from bottom to top (head turned left, as ISO 129 asks) or from top to bottom (head turned right, as before): Vertical text, in the dimension's properties or its style.

### Improved
- Large drawings are much faster: a DXF of twenty thousand lines is imported in a fraction of a second instead of forty seconds, deleting thousands of objects is immediate, and a plan of two thousand walls with their doors redraws in a few hundredths of a second while it is dragged, instead of more than one.
- A drawing saved by a newer version keeps what this version does not know when it is opened and saved again, and one in a format this version cannot read is refused with a message that says so.
- A drawing written by hand or by a script that refers to something missing (a wall type, a layer, a parent) opens with the problem put right and a note saying so, instead of being refused or refusing every change.
- Saving in the desktop app writes the new drawing beside the old one and then puts it in place, so a crash or a full disk while saving never leaves a half-written file.
- If one part of the window fails, the rest carries on, and the drawing can still be saved from what shows in its place.
- The assistant is told more precisely how drawings work: groups, wall types, dimension styles, every operation, and which properties it wrote that mean nothing (a misspelling), so that it corrects them. It can read chosen objects by id in large drawings.
- Claude Haiku 5.5, faster and much cheaper, replaces Claude Haiku 4.5 among the assistant's models.
- The desktop app asks once before the assistant reaches an AI service that is not on this computer, and its window can no longer be sent to another page.
- The installed desktop program can no longer be started as a plain Node program or have scripts loaded into it from outside.
- The command-line tool: `new` refuses to replace an existing file without `--force`, `validate` lists what opening a file would put right, `apply` warns about properties the format does not know, and `--version` prints the version.
- The right-click menu shows only what can be done to what was clicked: no Ungroup on a wall, no Create component on a component.

### Fixed
- A drawing with a wall whose wall type was missing opened, but then refused every change with "Unknown wall type".
- An order such as "top", written by the assistant or a script, stopped anything more from being added to that page.
- A stair or a window given a huge number of steps or panes, or an extension object repeated a huge number of times, froze the app.
- The Claude Code CLI provider now runs the CLI in the same folder every time, which carrying a conversation on relies on, and no longer leaves a new temporary folder behind for each request.
- Copying a wall that has a wall type failed with "Unknown wall type". A copied wall now brings its type along to the drawing it is pasted into, and a dimension its style.

## 0.8.5 — 2026-10-12

### New
- Zoom to selection (Shift+2), first in the right-click menu: picked from the list of objects, a thing is brought into view, to see where it is.

### Improved
- Pages are put in order by dragging them in the Pages panel, in place of the up and down arrows.
- Dragging a selected row in the Structure panel takes the whole selection along: the objects arrive together, in the order they had.
- The Export dialog stays open while a PDF is made, saying what it is doing, and Cancel or Esc stops it while a font is still loading, so no file turns up later. Contributed by @Seeker-Star.

### Fixed
- Double-clicking a component to edit it no longer moves the view: it stays where and as large as it was drawn, only the rest of the drawing goes away, and leaving it (Esc or Done) puts everything back where it was.

## 0.8.4 — 2026-10-12

### New
- A button in the toolbar aligns the selected objects (left, centre, right, top, middle, bottom) and spaces them evenly across or up and down.

### Improved
- A paper's panel gives its position (X and Y) at the top and no longer has stacking order, which means nothing for a sheet that is always beneath the drawing.
- The File menu no longer offers the example drawing: it is on the welcome screen, and in the command palette (Ctrl+K).
- A selected paper shows only its scale above it, as "1:100", and the panel no longer lists its width and height in the drawing: its format and scale say what it is.
- The paper's panel no longer has an "Export this sheet as PDF" button: exporting is in the File menu (Ctrl+P), with the other formats.

### Fixed
- Typing a scale for a paper of a size of its own changed what printed instead of what the sheet covers: the frame stayed as it was. It now does what pulling a corner does, for a sheet of any size.

## 0.8.3 — 2026-10-12

### New
- "On every sheet": draw a title, a logo or a north arrow once and it shows on every paper of the drawing. It is drawn in millimetres of real paper, so it keeps its place and its printed size when a paper is moved or its scale changed, and on a sheet of another format each thing stays in the corner it was drawn nearest to. Open it from the panel of any paper; a paper can leave it out. Leaving it brings back the view and the paper one came from.
- New text fields: `{sheet}`, `{scale}` and `{format}` say the name, the scale and the format of each sheet in what is drawn on every sheet, and `{project}`, `{client}`, `{address}` and `{author}` what the drawing says about itself.

### Improved
- Layers no longer have "show on every page": what it put on every page stood at one place in the drawing and did not follow a paper or its scale. "On every sheet" does that job. In a drawing that used it, what was on such a layer now shows only on the page it was drawn on.

## 0.8.2 — 2026-10-12

### New
- A DXF laid out as a sheet, as AutoCAD's paper space and SketchUp LayOut write them, comes in as that sheet: a paper at its scale, what is drawn on it, and what each of its windows shows of the model, at its true size and cropped to the window. LayOut's own layers are found again.
- DXF import reads much more: blocks placed in the drawing (as groups), hatches (as fills, plain or patterned, joined to the outline they fill), curves, filled shapes, dimensions and leaders with their notes (as dimensions and annotations), and the colours, line weights, dashes, fonts and bold of what it reads.
- `opencalque import drawing.opencalque a.dxf b.dxf` on the command line makes one drawing of several DXF files, a page each, with the pictures they refer to.

### Improved
- A `{page}` or `{page-number}` written on a shared layer says the page it is seen on, so one title kept on a shared layer names every sheet.
- Moving a paper no longer moves what is drawn on it: the sheet slides over the drawing, so it can be put where it frames what to print. Copying and duplicating a paper still take along what lies on it.
- Pulling a corner of a paper changes its scale instead of its shape: an A4 stays an A4 and covers more or less of the drawing. The corner keeps to the diagonal, which is shown, and the scale goes by round values (1:20, 1:25, 1:50…). Hold Alt for a sheet of any size.
- A selected paper shows what it is above it, as "A4 · 1:100", instead of its width and height in the drawing.
- Changing the scale or the format of a paper keeps its middle in place, so what it frames stays in the middle of the sheet instead of ending up in a corner.

### Fixed
- Text from a DXF came in a quarter too small, and went out a third too large: a DXF gives the height of a capital letter, not the size of the font.
- Multi-line text from a DXF kept stray formatting codes such as "\l" in front of its words.

## 0.8.1 — 2026-10-12

### New
- The interface in Japanese, chosen under Preferences › Language or followed from the system. The component library, doors, windows and stairs are named in Japanese too.

### Improved
- Japanese text in an exported PDF is drawn with a Japanese font, so its kanji take their Japanese forms rather than the Chinese ones. A text is taken as Japanese when it has kana, or when the app is in Japanese.

## 0.8.0 — 2026-10-12

### New
- The interface in Chinese (Simplified), chosen under Preferences › Language or followed from the system. The component library, doors, windows and stairs are named in Chinese too.

### Fixed
- Exported PDFs print Chinese, Japanese kana, Greek, Cyrillic and the letters of Central and Eastern Europe and Vietnam, which came out as "?". The fonts ship with the app and a PDF carries only the letters it uses; the text can still be searched and copied. Korean is not covered yet.
- A DXF export writes letters beyond plain ASCII (accents included) in the form CAD programs read whatever the language of the computer, instead of letting them turn into other characters; a DXF written that way also imports with its letters intact.

## 0.7.0 — 2026-10-11

### New
- Feet and inches. A new unit in Preferences shows and reads lengths the way American plans do, as 7' 6 1/2", to the nearest half, quarter, eighth, sixteenth or thirty-second of an inch. Type them as you like: 7'6", 7' 6 1/2", 7-6, 90". Dimensions can be shown that way too, and whatever the unit in use, a length typed in feet and inches is understood.
- A Split tool in the toolbar (K): point at a wall, a line or a polyline and it shows where it would be cut, with the length of each part on either side, measured by a line with arrows from each end to the cut (following a curved wall); click to cut it there. The cut keeps to whole grid steps from the start, or to where another object lines up; Alt cuts exactly under the pointer.
- A Rotate tool (E): click the point to turn about, then a second point for the line the turn starts from, then the selection turns with the pointer, the angle shown between the two lines; click to apply, or type the angle. It shares a button with Mirror horizontally and Mirror vertically (the new names of the two flips), which act on the selection at once. The Transform section of the properties is gone: the box around a selection still scales from its corners.
- Split the wall in two, in the Object menu: the wall becomes two, with a corner in its middle (the Split tool cuts it wherever you point). Split it twice and the part in between is a wall of its own, to delete or to change.
- A tap on Space puts down the wall or shape being drawn and goes back to the Select tool, which is usually what comes next; held, Space still moves the view.

### Fixed
- Curved walls joined to another wall, curved or straight, no longer grow a spike, a triangle or a stray corner at the joint: the corner is found where the faces really meet ahead of the joint, not along a tangent nor where a curve crosses the other wall a second time. Two tightly curved walls that leave their joint almost the same way and bend apart (a wall cut in two, then each half curved) meet where their faces cross, and the line drawn between them runs there instead of doubling the cut-off corner.
- The line where two walls meet now takes the colour, weight and kind of line given to it from either wall; before, only one of the two walls was listened to, so a change made from the other seemed to do nothing. Picking a kind of line for an end that had none now shows it at once.
- A selected object with a patterned fill is outlined in blue, its pattern left as it is: the pattern was lit up too and hid the shape.
- The colour window no longer jumps above or below its field when what it shows changes; it stays where it opened and scrolls when it is too tall.
- A click outside the colour window on the name of its row (Colour, under Stroke or Fill) closes it for good: it used to close and open again at once.
- Copying an instance of a component and pasting it into the same drawing made a new component, a copy of the first; it now places another instance of the same component. Pasted into another drawing, separate copies of it share one component there too.
- Angles on the drawing (the angle tool's reading, a rotation) were written as if they were lengths: with lengths in metres, 36° read 0.036°. They are now in degrees whatever the unit.
- A key pressed while a list of the toolbar or a menu of the menu bar is open closes it; a shortcut still does its work, so W with the shapes list open closes it and takes the wall tool.
- Closing a run of walls with a double-click no longer draws a tiny extra wall when the pointer moves a pixel or two between the clicks (snapping could take it to the next grid point or to the face of the wall just drawn), and a slower double-click, as the system counts one, still closes the run.

### Improved
- The Dimension tool shares a button with Text and Annotation.
- The lists of the toolbar's buttons are as wide as their longest name, each on one line, and show the tool in use in the accent colour rather than with a tick in front.
- A double-click on a wall selects the walls joined to it end to end, around a room or along a run, stopping where three walls meet; a second double-click takes in every wall that holds together with it.
- The look of a shape is in two sections that say what they are about: Stroke (colour, weight, kind of line) and Fill. The fill's pattern has rows of its own under its colour: the kind from a row of pictures, "none" first, then its spacing, angle and stroke colour, so a hatched object shows it at a glance; the colour window is a colour window again, without the Plain and Pattern tabs. A wall shows a pattern from its type as inherited, like its other properties, and wall types tick a pattern apart from a fill. Only what applies is shown: a line has no fill, a polygon no ends.
- Closing or opening a polyline, and curving it through its points or straightening it, are commands in the Object menu and the right-click menu, not boxes among its measurements.
- One tool for lines, polylines and polygons. The line tool (L) goes on from point to point: Esc after one segment leaves a line, after several a polyline, and a double-click, or a click back on the first point, closes it into a polygon that can be filled. A click back on the last point, a pixel or two off, ends it rather than adding a tiny segment. The separate polyline tool is gone.
- The welcome window shows the language and the unit, to correct in one click. At a first start the unit follows the computer: feet and inches where plans are drawn in them, millimetres elsewhere.
- The look of a wall can be split line by line: the button beside Stroke in a wall's properties opens its two faces and the line across each end. Pointing at one of them rings that line on the drawing, where it is actually drawn (along the joint at a corner), leaving the line itself in sight. Each takes the wall's colour, weight and kind of line, marked as inherited, until it is given its own, which is marked too, with an arrow to go back to the wall's; "no line" is one of the kinds of line. A wall split in two simply has the line at its cut drawn, at any angle and however the halves are moved afterwards; choose no line there and the two read as one wall again. The corner of two walls has the same choice, Line between them.
- A corner now says what it does. Left alone it is Automatic: a sharp corner, cut off when the walls meet at less than 60°; its picture shows which of the two it is drawing. Sharp corner and Cut off are firm choices that hold at any angle, so a point can be kept on a sharp corner, or a right angle cut off. Drawings open as before: their corners were automatic all along.
- The joint of a corner is picked from small pictures, and a wall's own properties now show how it is finished at its start and at its end, from its own side: automatic, sharp, cut off, rounded, running past the other wall or stopping against it. Choosing there sets both walls of the corner, so they never disagree.
- The joint where "one wall runs past the other" is now right at every angle: the wall that stops is cut flat against the face of the one that passes, with no gap and nothing sticking out, and two walls that nearly carry on from one another meet at their corner with the line between them drawn through it. Before, it was only right at a right angle.
- A double-click now means one thing, going inside what was clicked (a component, a group, a text). It no longer cuts a wall: that is the Split tool.
- The quantities are exported in feet, square feet, cubic feet and inches when lengths are shown in feet or inches.
- The arrow keys hold a direction while dragging too, not only while drawing: with the button down on an object, a wall end, a corner or any point of a shape, the up or down arrow keeps the movement upright and the left or right arrow keeps it level. A point or a corner held this way stops level with whatever is pointed at elsewhere, as a wall being drawn does.

## 0.6.0 — 2026-10-10

### New
- Curved walls. Select a wall and drag the handle in its middle sideways, or type a Curve in its properties: the wall follows an arc through its two ends. It joins the walls at its ends, takes doors and windows, bounds rooms (their area follows the curve) and is measured round its curve in the quantities and in every export. Set Curve to 0 to straighten it.
- Snapping to more than points: the middle of a line, the place where two lines cross, the foot of a perpendicular from where the line being drawn started, and the line itself. A sign and a word beside the pointer say which one it is. The faces of walls and their corners can now be snapped to, so a dimension can be taken from face to face.
- Smart guides: an object being moved lines up with the sides and the middle of the others, and takes the same gap as its neighbours keep between them. Lines show what it is lined up with, and the equal gaps are marked with their size. Where nothing is near, it goes by the grid as before; Alt turns it off.
- Hold a direction while drawing: with a wall, a line, a divider or a polyline started, the up or down arrow keeps it upright and the left or right arrow keeps it level (the same key again lets go). The pointer then only says how far it goes: point at any point elsewhere on the drawing and the wall stops exactly level with it, a dotted line showing what it was taken from. Otherwise it goes by grid steps and stops on a wall it crosses.

### Improved
- The hatching of a fill is no longer something the pointer snaps to.
- Several objects selected together can be dragged from anywhere inside the box around them, the empty space between them included. A plain click there still lets the selection go.

### Fixed
- Windows: with the light theme chosen on a computer set to dark, the minimise and maximise buttons at the top right showed no highlight under the pointer, and dialogs came up dark. The window now always follows the theme of the app.

## 0.5.0 — 2026-10-10

### New
- OpenCalque in a browser, with nothing to install: https://opencalque.com always runs the latest version.
- Quantities: File → Export → CSV writes a table for a spreadsheet with the rooms and their areas, the walls (length, ground covered and, once a wall height is given, the area of their face less doors and windows, and their volume), the doors and windows counted by kind and size, and the wall types layer by layer.
- Wall types, in their own panel. A type defines what you tick, and only that: what the wall is made of ("Plaster 15, Brick 200", or just a material), its thickness, height, fill, outline colour, weight and kind of line. Give a type to walls in their properties or choose it in the bar above the tools; its walls take what it defines, and changing the type changes them all. A wall can still be given a value of its own: it is marked as an exception, with a button to go back to the type. Measured layers are drawn as lines inside the wall.
- Dimension the selected walls (Object menu): a chain of dimensions along each wall, through each side of its doors and windows, with the whole length beyond, on the outside of the plan.
- Patterned fills. The window that chooses a fill now starts with Plain or Pattern: lines, cross-hatch, planks, tiles, dots for concrete, zigzag for insulation, each with its spacing, angle and stroke colour, over the fill's colour. A wall type can define one, so a material is read from its hatching.
- Measure an angle (the arrow beside the measure tool, or Shift+M): click the corner, then a point along each side, and read the angle between them.
- Walls can have a height, and doors and windows too. Nothing of the plan is drawn with them; they are what the quantities measure with.

### Improved
- One Export in the File menu (Ctrl+P or Ctrl+E): a window where you choose the format, PDF, SVG or DXF, then what goes in it, the sheets to print or the page to export.
- One Import in the File menu (Ctrl+I) for everything: a picture or a PDF to trace, a DXF, another drawing for its components, or an extension. The app sends the file where its kind belongs.

## 0.4.2 — 2026-10-10

### New
- A dark theme. Preferences › General › Theme chooses light, dark, or the same as the system (the default); View › Dark theme switches between them. The drawing is shown light on dark too, which can be turned off to keep its paper colours. Exports and printing are never affected.

### Improved
- Shift while dragging the end of a wall or a line now holds it firmly on the line it lies on, at any angle: the grid no longer pulls it off, a dashed line across the view shows the line it is kept on, and the end stops on walls that line crosses. Shift on a corner keeps it on the line of one of its walls.

## 0.4.1 — 2026-10-09

### New
- Walls can be drawn along a face: with the wall tool, the bar above the tools chooses whether the points you click run along the left face, the middle or the right face of the wall. Corners of a run still meet.
- Extend and trim: a wall end runs on to the next wall in its way, or what sticks out past a wall is cut back to it. From the Object menu for the selected walls, or from the right panel for a selected wall end.
- Shift while dragging the end of a wall or a line keeps it on course: the end slides along the line it already lies on, or swings to level, upright or 45°. Shift while dragging a corner moves it along one of its walls.

### Fixed
- macOS: the app no longer opens with "OpenCalque is damaged and can't be opened" on Apple-silicon Macs. It is still not signed by an identified developer, so the first time it has to be opened with a right-click, then Open. There is now a build for Intel Macs as well.

## 0.4.0 — 2026-10-09

### New
- A smarter title block. It is built from what there is to say: an entry left empty takes no room, and the block is only as tall as it needs to be. Each sheet ticks which entries it shows: project, client, address, sheet name, page name, author, scale, format, date, sheet number.
- Project, client, address and author are said once for the drawing and appear on all its sheets; the project is the drawing's name unless you give another. A text too long for its place is set smaller instead of running out of the block.

### Improved
- The example flat is laid out as a flat is: the entrance opens on a hall that serves the living room, the bedroom and the bathroom, and the kitchen is a corner of the living room.
- The points of a selected object (the ends of a wall or a line, the corners of a shape) are round and a little larger, so they read as points to drag; the corners of a selection box stay square.
- Components and library objects are solid: a chair, a table or a cabinet drawn as an outline hides the floor pattern under it instead of letting it show through. Give one a fill of its own to colour it.

### Fixed
- After undoing the move of a wall corner, the blue dot of the selected corner no longer stays where the corner had been dragged.

## 0.3.2 — 2026-10-09

### Improved
- Extensions are installed, removed and switched off on the Extensions page of Preferences; they no longer have a window of their own or an entry in the menu.
- Choosing a colour opens on a picker (a square for how vivid and how bright, a band for the hue, the colour's code to type), then the colours picked lately, then the shared colours, in one window.

## 0.3.1 — 2026-10-09

### Improved
- The ends of a line, a dimension or an annotation, and the kind of line (solid, dashed, dotted…), are picked from a row of pictures instead of a list of names, in the right panel and in the bar above the tools.
- The colour of a layer, and the colour of the next shapes in the bar above the tools, can be linked to a shared colour like any other colour.
- Shared colours have a panel of their own, Colours, beside Structure, instead of sitting under the layers.
- At start, nothing in the welcome window looks selected, and the window's own buttons no longer stand out in white while a window of the app is open.
- Walls meeting at a sharp angle (under 60°) get a chamfered corner by default instead of a long spike. Right angles and wider keep their sharp point.

## 0.3.0 — 2026-10-09

### New
- Import DXF (File menu, or drop the file): lines, polylines, circles, arcs, ellipses and text come in on their layers, in millimetres.
- Arcs: give an ellipse a start and an end angle in the right panel and it is drawn as an arc.
- Curves: tick Curved on a polyline and it flows through its points.
- Repeat (Object menu, or Modifiers): draws an object again in a row, or in rows and columns, without adding objects.
- Text can be bold, and aligned left, centred or right.
- A PDF with several pages asks which page to import.

### Improved
- PDF export includes PNG pictures as well as JPEG ones.
- PDF export prints text in the font that matches its own: sans-serif, serif or monospace, plain or bold, condensed.
- DXF export draws walls that meet in a T as one outline: no line across the end of the wall that stops, and the side it meets is open.

## 0.2.1 — 2026-10-09

### New
- Compass (north) in the component library: a compass rose to place and turn, with its size and letter.

### Improved
- A component or an object is picked by clicking anywhere inside it, even when it is drawn as an outline; a floor pattern underneath no longer takes the click.
- Menus are light, like the rest of the app.
- A lighter toolbar: the zoom reading is in the corner of the drawing beside the pointer's position, the command list is under Preferences (Ctrl+K), and the eyedropper is in the Style section of the right panel (still I on the keyboard).
- The list of a colour field has a width of its own, so its choices are read whole; it opens above the field when there is no room below and stays inside the window.
- Resetting the keyboard shortcuts is offered on the shortcuts page of Preferences only, not in the menu.
- The Objects panel is called Structure and no longer repeats its name under its tab.
- The cross that closes a panel tab is smaller and shows only under the pointer.

## 0.2.0 — 2026-10-09

### New
- Welcome window when the app starts: begin a new drawing, open a file, reopen a recent one (desktop app), or start from the example apartment.
- About window with the version and these release notes.
- Installers: Windows (setup and portable), macOS and Linux builds are attached to each release on GitHub.
- Pages can be duplicated with everything on them, and moved up or down in the list.
- Shared layers: what is drawn on a shared layer shows on every page, for a frame, a logo or a title block.
- Text on several lines. Enter starts a new line; Esc or a click elsewhere finishes.
- Fields in text: {date}, {page}, {page-number}, {pages} and {document} are filled in by the drawing.
- Annotations can run straight or with a square elbow as well as curved.
- Line weights in printed millimetres (0.13 to 1.4 mm), kinds of line (dashed, dotted, dash and dot) and arrows at either end of lines and polylines.
- The bar above the tools sets the colour, weight and kind of line of the next shapes.
- Several objects selected: the properties they have in common are shown and changed together; values that differ read "Mixed".
- Eyedropper (I): click an object to give its look to the selection, or to the next shapes.
- Align and space evenly: six alignments and two distributions, in the right panel.

### Improved
- Preferences can switch the welcome window off.
- Links in the app open in your browser.

## 0.1.0 — 2026-10-09

### New
- First public version: walls that join at any angle, doors, windows and stairs, rooms with areas and floor patterns, dimensions, annotations, papers at scale, components and a component library.
- Selectable wall corners with a choice of joint.
- Shared colours.
- Export to PDF at true scale with a title block, to SVG and to DXF.
- An assistant that edits the drawing from a description, with Claude, a local model or any OpenAI-compatible service.
- English, French, Spanish and German.
- A command-line tool and a published JSON format.
