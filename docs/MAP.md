# Where things are, by what you see

A report names what it sees ("the Layers panel", "the levels down the side of the 3D"); this page
says which file holds it, so that the search starts in the right place. What each file of the core
does is in ARCHITECTURE §3, "Repository map", and how a part works in its own section there. Paths
are under `apps/web/src/` unless they say otherwise. Keep this page short: one line for what a
person can point at, none for internals.

## Around the drawing

| What you see | Where it is |
| --- | --- |
| The menu bar (File, Edit, Object…) and its items | `MenuBar.tsx`; every item is a command of `commands.ts` |
| The tabs of the drawings open, under the menu bar | `DocumentTabs.tsx` draws them; `tabs.ts` keeps the drawings not shown; opening and closing in `actions/file.ts` |
| A shortcut, a menu item, anything a key does | `commands.ts` (`keys`); the list in Preferences reads it. Shown in `docs/GUIDE.md` |
| The right-click menu on the canvas | `ContextMenu.tsx` (command ids) |
| The toolbar at the bottom, its tools and their hints | `toolbar.ts`, `tools.ts` (hints by `drawStep`), icons in `icons.ts`; its buttons and their lists in `Stage.tsx`; the bar above the tools in `QuickBar.tsx`: a row of the tool's settings, its modes first, as wide as its widest mode (the fields of the others `reserved`), and over it, while a shape is drawn, a row of what is measured from the point clicked (the Window, Roof and Stair buttons' modes in `placeModes.ts`; a stair's width, turn and way, `StairSettings`) |
| The bar over the toolbar while drawing (sizes to type, colours, a wall's justify) | `QuickBar.tsx` |
| The area of the drawing, the status bar (pointer position, zoom), align / stack / space | `Stage.tsx` |
| The bar over the canvas while going through placements | `InstanceBar.tsx` |
| Every window over the editor | `Modal.tsx`, opened through `windows.ts`; each window in its own `*.tsx` (`Preferences`, `ExportDialog`, `WarehouseDialog` (the object library), `SendToPageWindow`, `DrawingSettingsWindow`, `QuestionWindow` (`ask` in `windows.ts`)…) |
| A toast | `windows.ts` (`toast`) |
| A tooltip | `Tip.tsx` (`startTips` shows every `title`) |
| A dropdown | `Select.tsx`; a "···" menu: `MoreMenu.tsx` |
| Fields: a number, a length, a colour, a fill, a line | `ui.tsx` (`Field`, `scrub`, `EditableText`), `ColorChoice`, `FillChoice`, `StrokeChoice`, `WeightChoice`, `MaterialChoice`, `HatchFamily` |
| The command palette | `CommandPalette.tsx`, `commandSearch.ts` |

## Panels

Each panel's frame is `[data-panel="<id>"]`, the ids of `PANELS` in `dock.ts`: `pages`, `layers`,
`components`, `objects` (Structure), `colors`, `materials`, `dimensionStyles`, `properties`,
`assistant`, `problems`, `circuits`. Their place, rails and dragging are `Layout.tsx`; showing one is `dock.ts`.

| Panel | Where it is |
| --- | --- |
| Pages (and the levels under a page) | `panels/LeftPanel.tsx`: `Pages`, `PageRow`, `LevelRow`, `PageMenu` |
| Layers | `panels/LeftPanel.tsx`: `Layers` |
| Components | `panels/LeftPanel.tsx`: `Components`; entries in `entries.ts`, `variants.ts` |
| Structure (the tree of the page) | `panels/LeftPanel.tsx`: `Objects`, `ObjectRow`; filters in `panels/drill.ts` |
| Colours | `panels/LeftPanel.tsx`: `Colors` |
| Materials | `panels/MaterialsPanel.tsx`; dragging one onto the plan: `materialDrag.tsx` |
| Dimension styles | `panels/DimensionStylesPanel.tsx` |
| Circuits (the consumer unit) | `panels/CircuitsPanel.tsx`, its actions `actions/circuits.ts`; what it counts `panelOf` in `core/src/networks/circuits.ts`; the colours on the plan `canvas/circuitMarks.ts`; the Circuit field `CircuitChoice` in `panels/properties/FieldRow.tsx` (probe `circuits`) |
| Properties | `panels/properties/Properties.tsx`, one file per kind of section (`walls.tsx`, `paper.tsx`, `modifiers.tsx`, `building.tsx` (levels), `viewpoint.tsx`, `sun.tsx`, `tables.tsx`…); the rows `FieldRow.tsx` |
| Fields tied by a calculation (a stair's): what a field changes outlined and said, what is said beside a heading (`Aside`), a number marked as not right (`Warned`) | `LinkedRow` in `panels/properties/FieldRow.tsx`; which, in the kind's data (`LinkedDef`) |
| The ⓘ beside Selection, for a stair: what its sizes measure, drawn | `panels/properties/stairMeasures.tsx` |
| Assistant | `panels/AssistantPanel.tsx`; the loop `ai/agent.ts`; its replies drawn as Markdown by `MarkdownText.tsx` (`markdown.ts` reads it), as the Feedback window's answers |
| The Assistant's proposal cards: summary, problems, Preview / Adjust / Decline / Approve, Undo | `panels/ProposalCard.tsx`; their states and actions `ai/review.ts`; what a proposal holds `ai/proposals.ts`; the draft `ai/draft.ts` |
| A proposal previewed on the plan, its banner; the Assistant's cursor (in its rose), its label, the marker at the edge | `canvas/AssistantLayer.tsx`, painted by `canvas/assistantPaint.ts`; where the cursor goes `ai/work.ts` |
| The title block: its layouts, and the drawing's own | `TitleBlockLayout` in `DrawingSettingsWindow.tsx`, what each sheet says `panels/properties/paper.tsx`; taken from a file `takeTitleBlock` (`actions/file.ts`); in the core `titleBlock`, `ownTitleBlock` (`kinds.ts`), `templates.ts` |
| "Added by the Assistant" at the bottom of Properties | `panels/properties/origin.tsx`; clearing it in Drawing settings `DrawingSettingsWindow.tsx` (`AssistantHistory`) |
| The experts: who they are, their colours, what each may change, their briefs | `ai/experts.ts`; how they are run, the conversation's tools `ai/team.ts`; needs, notes, reports, "To" `ai/board.ts` |
| The welcome of an empty conversation (what it does, its team), the New conversation button beside the conversations, the list after `@` or `/` | `Welcome`, `SpeakerDot`, `suggestions` in `panels/AssistantPanel.tsx` (probe `assistant-welcome`) |
| Who is at work in the conversation: the spinner in an expert's answer or discussion line, or in the Assistant's bubble, its wait drawn as its folded thinking; one expert's answer in the thread, several experts' discussion | `VoiceBubble`, `said` (its work as rows: `ThoughtRow`, `ToolsRow`, `TurnStatus` in `assistantEntries.tsx`; folded once done), `ThoughtToCome`, `Spinner`, `ExpertAnswer`, `Discussion` in `panels/assistantThread.tsx`; `.work-spinner`, `.voice-bubble-doing` in `styles.css`; probe `assistant-working` (stages each without a model) |
| The Assistant's log in development (each step of a request, its time, tools, tokens and cards) | `ai/trace.ts` (`traced` wraps each session in `sessionFor` of `ai/chat.ts`); written by `log:write` in `apps/desktop/src/main/index.ts`; summed up by `scripts/trace.ts` (`pnpm trace`); `opencalque.trace()` |
| The conversation by turns: the voice of a turn, an expert's answer, the discussion of several (the arrow unfolds it), the cards to decide on, the line of what it changed (Show, Undo) and Set aside at its foot, ↺ beside a message | `panels/assistantThread.tsx` (`thread`, `TurnFoot`, `ChangesLine`, `Rewind`); undoing a turn `undoTogether`, one Ctrl+Z a turn `collapseTurn` in `ai/review.ts`; one entry drawn by `entryOf` in `AssistantPanel.tsx` |
| In the conversation: a speaker's header, a need, a plan of rooms, a report card, the picker of whom to write to (start of the composer's buttons), the experts' history (clock) | `panels/assistantEntries.tsx`; icons and colours `panels/speakers.tsx` |
| Notes pinned on the plan by the experts | `canvas/NotesLayer.tsx` |
| A card's conflict line (See both, Ask for arbitration), Approve anyway | `ConflictLine` in `panels/ProposalCard.tsx`; found by `ai/conflicts.ts`, kept in `conflicts` of `ai/review.ts` |
| The experts' names at the head of the Assistant (filter, file on right-click), the bar of cards waiting with Approve all, the tokens gauge | `panels/ExpertDossier.tsx` (`ExpertFilter`, `Dossier`, `WaitingBar`, `TokenMeter`); the order `approvalOrder` in `ai/review.ts`; the count `meter` in `ai/chat.ts` |
| The card previewed, the cursors and the notes in the 3D | `perspective/AssistantLayer3D.tsx` (`usePreviewed`, raised by `Stage3D.tsx`) |
| Preferences › AI › Economical coordinator | `Preferences.tsx`; `THRIFTY_MODELS`, `settingsFor` in `ai/chat.ts` |
| Edit › Select what was added by | `AddedByMenu.tsx`, commands `assistant.selectAddedBy.*` in `commands.ts`; read from `origin` by `ai/history.ts` |
| The model button of the composer and its picker (search, providers, models, thinking effort) | `panels/ModelPicker.tsx`; the models of a provider `listModels`, `chooseModel` in `ai/chat.ts` |
| An object the Assistant or an expert names by its id, drawn as a chip with its name that shows it | `withObjects`, `ObjectText`, `readable` in `panels/objectText.tsx`; used by `MentionText`, `NeedLine`, `Reply` (`AssistantPanel.tsx`, through `Markdown`'s `words`) |
| Preferences › AI › Services: each service switched on or off, its settings under it | `ServiceList`, `ServiceRow`, `ServiceSettings` in `Preferences.tsx`; `ai.on`, `isOn`, `reachable`, `switchService` in `ai/chat.ts`; probe `ai-services` |
| A trade's sheet: its card (small, large in a window, Open the page, Export as PDF…), the command Prepare the plan of a trade | `panels/SheetCard.tsx`, `sheetOf` in `ai/proposals.ts`, `actions/tradeSheet.tsx`; the words `actions/sheets.ts`; what it makes `tradeSheetOps` in `packages/core/src/trades.ts` |
| The shield of the composer (Full access, the default, or Ask for approval) | `panels/ApplyModeButton.tsx`; the modes `ai/applyMode.ts`; applied as it comes in `propose` of `ai/chat.ts` |
| Preferences › AI › Call on experts, The team (colours, briefs, experts left out) | `Preferences.tsx` (`TeamSettings`, `TeamRow`, `BriefField`); the texts `tradeBrief`, `EXPERT_RULES`, `standardsOf` in `ai/experts.ts` |
| Problems | `panels/ProblemsPanel.tsx`; what is checked `packages/core/src/check.ts` |
| What to try (dev server only, `--note`) | `DevNoteWindow.tsx`; the note and its steps `devNote.ts`, served by `apps/web/devNote.ts` |
| A panel's head: search, buttons, its menu | `panelHead.tsx` (`SearchToggle`, `PanelSearch`), `panelMenu.tsx` |
| Rows dragged to reorder (pages, layers, levels) | `rowDrag.ts` |

## The canvas

| What you see | Where it is |
| --- | --- |
| A press, a drag, a release of each tool | `canvas/gestures/` (`index.ts` lists them); `canvas/CanvasView.tsx` only dispatches |
| How things are drawn on screen | `canvas/draw.ts`, from primitives of `packages/core/src/kinds.ts` |
| What is under the pointer: grips, wall corners and faces, names of papers | `canvas/picking.ts`; objects: `scene.ts` (`hitTest`) in the core |
| A box's grips and knob, outlines shown while editing | `canvas/runtime.ts` |
| What a drawing tool makes, and the sizes shown while it does | `canvas/shapes.ts` |
| The wheel, a trackpad, a pinch | `canvas/wheel.ts`; held while dragging: `CanvasView.tsx` |
| Snapping and its menu | `snaps.ts`, `SnapMenu.tsx`; the core's `snap.ts` |
| The dimensions shown while moving one thing | `canvas/clearances.ts` |
| A name over an elevation or section, its grips | `canvas/ElevationLabels.tsx` |
| Something dragged onto another page through the Pages panel | `pageCarry.ts` |
| Something dragged from the library or a panel onto the plan | `carry.ts`, `drop.ts` (files dropped), `modifierDrop.ts` |
| A page, a group, a component gone into, and back | `navigation.ts` |
| The levels drawn faint under a level's plan, and what shows around a group gone into | `surroundings.ts` (which levels: `faintLevels` in `plans.ts`); painted before the plan, so anything filled on a floor hides them |
| Floors on the plan (rooms, slabs) and the holes in them (floor openings) | `kinds.ts` (`room`, `slab`); the holes `floorOpenings`, `cutOut`, `oneRing` in the core's `rooms.ts` |

## The 3D

| What you see | Where it is |
| --- | --- |
| The 3D view of the page | `perspective/Stage3D.tsx`, drawn by `perspective/render.ts` from `massing.ts` in the core |
| A viewpoint's frame on the plan | `perspective/ViewFrames.tsx` |
| The buttons over a 3D view (orbit, pan, zoom, see it all, walk) | `perspective/NavBar.tsx`, `perspective/walking.tsx` |
| The levels down the side of a 3D view (heights, open, hidden) | `perspective/LevelLadder.tsx`, its figures `perspective/ladder.ts` |
| Which levels a 3D view shows | `perspective/seen.ts`, `perspective/storeys.ts` |
| What a viewpoint raises (its building, the plot round it) and which spaces get a ceiling | the core's `massing.ts` (`buildingAround`, `withinPlots`, `plotGround`); the page's 3D (F3) raises the whole page |

## What is not on the screen

| What | Where it is |
| --- | --- |
| The drawing, the selection, the page shown, undo | `store.ts` (`apply`, `preview`/`commit`, `select`) |
| Preferences | `prefs.ts` |
| Every text in every language | `i18n.ts`, `locales/*.ts` |
| Saving, opening, exporting | `actions/file.ts`, `platform.ts`, `autosave.ts`, `recovery.ts` |
| Copy, paste, duplicate | `actions/clipboard.ts`, the core's `clipboard.ts` |
| A handle on the running editor, for scripts | `debug.ts` (`window.opencalque`; docs/RECIPES.md) |
| Drawings to open in tests and probes | `e2e/build.ts` |
