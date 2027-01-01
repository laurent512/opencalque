# Recipes, and what trips tests up

How the usual changes are made here, and the traps the browser tests hold, learnt by falling into
them. The rules themselves are in AGENTS.md and ARCHITECTURE; where a thing lives, in docs/MAP.md.
Add a recipe when a change took a while to find out how to make, and a trap when one cost a run.

The code is written by hand in one style (no semicolons, single quotes, lines up to about 300
characters) and the repository has no Prettier config: `npx prettier` on a file rewrites it whole
in Prettier's defaults. Leave formatting alone, or pass `--no-semi --single-quote --print-width 300
--trailing-comma all` on a file of your own only.

## Looking at the app

Before changing what the editor does, look at it doing it; after, look again.

- **`pnpm probe`** opens the editor in a headless Chromium (no window comes up), runs an expression
  or a script against it and keeps screenshots in a folder it prints (`scripts/probe.ts`):
  - `pnpm probe -e "opencalque.summary()"`: the page shown, the selection, how many of each type.
  - `pnpm probe --open plan.opencalque -e "opencalque.ids('Kitchen')"`: a drawing of the reporter's.
  - `pnpm probe scripts/probes/example.ts`: a script, `export default async ({ page, app, open, shot, onScreen, building }) => …`,
    with Playwright's `page` for clicks and keys. Copy the example to start. A function of the script handed to `page.evaluate` that declares functions of its own fails with `__name is not defined` (tsx names them): hand it the code as a string.
  - With no `--url` it serves the editor itself and stops it after; `--url http://localhost:<port>/`
    uses a dev server already up (an issue's, in its Orca worktree).
  - A click at `onScreen(x, y)` lands on whatever is there: off the canvas, under the toolbar, a panel or the What to try window, it does nothing on the drawing and says nothing. Keep the points of a click near what the drawing holds, and look at the first screenshot when a click seems lost.
- **What the owner drew in the Orca browser tab** of an issue's server: `orca eval --worktree "path:$(git rev-parse --show-toplevel)" --expression "JSON.stringify(opencalque.state().doc.nodes)"` (read only; `$(pwd)` gives a path Orca does not match).
- **`window.opencalque`** (`apps/web/src/debug.ts`) is there in the dev server, and in any build
  once `localStorage['opencalque.debug']` is `'1'`: `state()`, `run('edit.copy')` (a command by its
  id), `open(json)`, `install(json)` (an extension written as data, as if imported), `ids(name)`, `select(...names)`, `show(page)`, `summary()`, `onScreen(x, y)`
  (where a point of the drawing is in the window), `drawing()` (without its assets), and the
  `store`, `actions`, `core`, `navigation`, `windows`, `prefs`, `registry` the app itself uses
  (`store` is the module: `oc.store.apply(ops)`, `oc.store.useStore.setState(…)`; `prefs` is the hook).
  Never import `/src/store.ts` from a page instead: after the dev server reloads a module, that is
  a second store, which the app does not see.
- **A drawing to look at**: `building()` from `e2e/build.ts` (levels, walls, rooms, doors, pages,
  sheets, plan views, any node with `node(type, fields)`); the same in a test and in a probe.
- **A building in 3D in a probe**: the page's 3D shows the level shown alone, open from above (no roofs, no ceilings); `oc.actions.setLook({ closed: true, below3d: [1], others3d: { shows: null, closed: true, plans: false } })` shows it whole with the level under it, and `oc.actions.setEye(pageId, { a, b, eyeHeight, pitch })` puts the eye (`scripts/probes/roof-windows.ts`).
- **Circuits in a probe**: `d.extra.networks = { … }` in `building()` and `networks: [id]` on a parametric object; `scripts/probes/circuits.ts` builds a room with too many lights on C1, a washer on a sockets circuit, an RCD of the wrong type and a socket on none, opens the Circuits panel and shoots it, the Properties of a socket, both tables and returns `panelOf`.
- **A list (`Select`) low in a panel closes as soon as it opens in a probe**: Playwright's click scrolls the panel to the button, and the list closes on any scroll under it (`useFloating`). `await button.scrollIntoViewIfNeeded()`, wait a moment, then click; a person clicks what they see, so this is the probe's, not the app's.
- **A viewpoint's picture**: `d.node('camera', { name, a, b, frame: { x, y, width, height } })` in `building()`, opened, selected and zoomed to fit (`view.zoomToFit`): its view is drawn on the plan, large enough to read.
- **What to try, shown in the editor tried**: `pnpm dev:web --port <port> --note <file>.md` (the same for `pnpm dev`; `apps/web/scripts/dev.mjs` takes `--note` out, which Vite refuses, and `apps/web/devNote.ts` serves the file) shows the Markdown file in a What to try window floating over the editor (`DevNoteWindow.tsx`), dragged by its head, its list numbered as steps, open from the start and again each time the file changes (View › What to try), and no welcome window then; the file may come later. The dev server only. `curl http://localhost:<port>/__dev-note` says whether a server has one.
- **The assistant without a service**: in dev, Preferences › Assistant › Provider › "Test model (dev only)" (`apps/web/devModel.ts`, served by the dev server, never built): streamed thinking and replies, the effort it was sent; "long", "slow", "tool", "markdown", "error" in a message change what it does; "picture" (or "image", "photo") makes it say how many pictures of the conversation it was sent (probe `assistant-pictures`: after another effort, a conversation reopened, a reload); `opencalque.assistant.send(text)`, `open(id)` and `fresh()` send a message and change conversation without clicking; "draw" makes it draw a room of four walls, which becomes a proposal card (probes `assistant-proposal`, `assistant-preview`, `assistant-cursor`, `assistant-follow`, `assistant-origin`, with `--url` of the dev server); "sheet" makes a trade's sheet with `make_trade_sheet` (the electrician's, or the trade the message names; probe `assistant-sheet`). To look at a sheet without the editor, draw `toSVG(doc, sheet.page, registry)` with `renderPng` (`packages/cli/src/render.ts`) from a throwaway vitest file. With the experts on, "kitchen" (or "cuisine") plays the team: the Assistant consults the kitchen designer, who plans, adds base units, pins a note, passes a need to the electrician and submits; Ask on the need has the electrician answer it (probe `assistant-team`, `--height 1400` for a taller panel); "kitchen together" (or "ensemble") has it consult the kitchen designer and the heating engineer side by side, whose cards clash (probe `assistant-together`: two cursors, the conflict, See both, filter, file, Approve anyway, the 3D). The debug handle's `opencalque.assistant` holds the Assistant's stores (`chat`, `review`, `work`, `board`) and `preview`, `approve`, `decline` by card id, and `cursor(speaker, page, base, draft, at)` starts a speaker's cursor on the canvas (thinking, its spinner turning), to reach a state without clicking. The test model strips the `<brief>`-like blocks of a message before it reads its words: an expert's brief names every trade. In `pnpm dev` it goes through the desktop bridge too.
- **`Electron uninstall`** from `pnpm dev` in a new worktree: pnpm did not run Electron's download; `node node_modules/electron/install.js` in `apps/desktop` (with `ELECTRON_RUN_AS_NODE` taken out) fetches it.
- **The Assistant with the Claude CLI**: the owner's only provider is the Claude Code CLI, which only the desktop app can call (`platform.claudeCli`): for them to try anything of the Assistant, start the desktop app, not `pnpm dev:web`, in an Orca tab of the worktree, `ELECTRON_RUN_AS_NODE` taken out and the renderer on a port of its own (5173 is the main folder's): `Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue; $env:OPENCALQUE_DEV_PORT=<port>; pnpm dev` (PowerShell). Its window comes up in front, as it should for the owner; probes and tests still use the web server and the test model.
- **What the Claude CLI streams**: `claude -p --output-format stream-json --verbose --include-partial-messages` gives `stream_event` lines (`text_delta`, `thinking_delta`), but its thinking deltas are empty (`"thinking_display":"updates"`, a token count only) unless the settings say `showThinkingSummaries: true`; try it in a scratch folder with a short prompt before changing `runClaude`.
- **Stopping a program started with `shell: true` on Windows**: `child.kill()` kills the shell only; the program goes on, its output still open, and `close` comes when it finishes. Kill the tree, `taskkill /pid <pid> /T /F` (`stopClaude` in the desktop main process).
- **What the Assistant did, step by step**: in development the desktop app logs each request to `assistant.log` in its logs folder (`ai/trace.ts`: what each speaker sent, its model steps with time, tools and tokens, tools refused, consultations, needs, cards and what became of them); `pnpm trace` sums up the last requests and flags what is worth a look, `--raw` gives the lines. Ask the owner to try a request in `pnpm dev`, then read it. In the dev server or a probe, `opencalque.trace()` gives the same lines from memory.
- **A real request, without the owner**: `pnpm assistant:run "<request>"` (`scripts/assistant-run.ts`) starts the built desktop app off the screen on a throwaway profile, pointed at the dev server on 6900 (`--url`), sets the Claude CLI as provider, sends the request and waits for it; its folder holds `assistant.log` (read it with `pnpm trace --file`), `conversation.json`, the drawing, `summary.json` and screenshots of the editor and the panel. Its `panel.txt` is what the panel showed each time it changed, line by line, with screenshots of the turn: how to see the order things appear in while it works. It costs the owner's Claude usage: run one when a change to the loop needs a real model to judge it. The provider's id is `claude-cli`; with a wrong one the panel says no provider is set up and the composer never shows.
- **A dev server left with half an edit**: two writes of one file in quick succession (a script that edits it twice) can leave the Electron dev server (6901) serving the first, `X is not defined` in the app while the file and `pnpm typecheck` are right; `touch` the file, and check what it serves with `curl -s http://localhost:6901/src/<file> | grep <name>`.
- **Reloading the desktop app in development**: Ctrl+R (Cmd+R) or F5 reload its window (`before-input-event` in `apps/desktop/src/main/index.ts`, not in a packaged app, which has no menu that would); F12 opens the DevTools.
- **Timing**: View › Performance monitor, and `pnpm bench` for a drag (AGENTS.md).
- **A DXF as a CAD program reads it** (no CAD program here): ezdxf, in a venv of the scratchpad (`python -m venv v && v/Scripts/python -m pip install ezdxf matplotlib`), then `ezdxf.recover.readfile` for its audit and `ezdxf.addons.drawing` (matplotlib) for a picture drawn from the hatches' definitions and the dimensions' blocks, as AutoCAD draws them. `dxfEntities`, `dxfLines` and `polylinePoints` (`packages/core/test/dxf-read.ts`) read one in a test.

## Changes

**A command** (anything a user can trigger): an entry in `apps/web/src/commands.ts`, `{ id, title: msg('…'), category, keys: ['Mod+Shift+X'], when, run }`;
a tool goes through `tool(id, msg(name), key, msg(search words))`. Menus, the palette, tooltips and
Preferences › Shortcuts read it from there. A key already taken goes to the first command only
(`shortcuts.test.ts`): search the file for the key before taking it, and say in `docs/GUIDE.md`
(and ARCHITECTURE, where it lists the key) what moved.

**A text the user sees**: `t('English text')` in a component, `msg('…')` in a table built at import,
`t('… {name}', { name })` for a value. Then the same English key with its translation in each of
the seven files of `apps/web/src/locales/` (de, es, fr, ja, ko, tr, zh); `pnpm test` fails on a
missing one. Write the translation, never the English again.

**A panel's search, its "···" menu**: `SearchToggle` and `PanelSearch` from `panelHead.tsx`, put in
its head with `PanelActions`; the menu is a `MoreMenu` of `{ label, icon, disabled, run }`. The
Materials and Layers panels show both (`MaterialsPanel.tsx`, `Layers` in `LeftPanel.tsx`), and
what they show when nothing matches.

**A name ready to type** after something is added: `renameNext(id)` (`renaming.ts`); the row reads
`useRenaming` and gives its `EditableText` `start={naming}` and `onStart={() => renamed(id)}` (`PageRow` in `LeftPanel.tsx`).

**Something dragged from a panel onto the plan or another row**: the browser's drag and drop, with
a type of its own on `dataTransfer` (`rowDrag.ts` for reordering rows, `MODIFIER_DRAG` in
`actions/modifiers.ts`, `materialDrag.tsx`); the canvas answers in `CanvasView.tsx`
(`onDragOver`/`onDrop`). A drag that starts on the canvas and goes to another page is `pageCarry.ts`.

**A change of the drawing**: operations through `apply` / `preview` + `commit` (`store.ts`); a core
helper returns `{ doc, ops }` and the ops are what is applied. Never write to `doc.nodes`.

**Before saying it is done**: `pnpm typecheck` (plain, then read the exit code), `pnpm test`,
`pnpm e2e` when the editor changed, `pnpm test -u` only for a drawing change that is meant
(AGENTS.md). A line in `CHANGELOG.md` (or the commit message's `Changelog:` in an Orca worktree).

## Traps of the browser tests

- **The dev server runs every effect twice** (React's StrictMode, `main.tsx`); the built app and `pnpm e2e` do not. What an effect lets go (`URL.revokeObjectURL`, a listener) must be made in that effect too, never in a `useMemo` beside it: the export window's preview was blank in the dev server alone.
- **Run one file, or one test, first**: `pnpm build:web` once, then `pnpm exec playwright test e2e/levels.e2e.ts -g "ladder"`.
  The whole run takes minutes; a test that fails under the load of all of them (an animation, a
  timeout) and passes alone is a flaky one, not the change: run it alone before blaming the change.
- **The stage holds two canvases**, the drawing's and the Assistant's layer over it: aim at the drawing with `canvas(page)` (`.stage canvas.canvas`), never `.stage canvas`, which a strict locator refuses.
- **`e2e/desktop.e2e.ts` runs whenever `apps/desktop/out/main` exists**, and the desktop dev app (`pnpm dev`) leaves one there without the renderer: its tests then fail on files not found. Run `pnpm build` before them.
- **The toolbar covers the bottom of the canvas**, and on a narrow canvas (the panels open, 1400 px wide) reaches near its left: a wheel or a click 60 px over the bottom lands on it once a button is added. Point 160 px up or more.
- **The `@clipboard` tests run after all the others**, as a project that depends on them: a `-g` that
  matches one runs the whole suite first. Run them alone with `--project=clipboard --no-deps`.
- **Tests run against the built app** (`vite preview` on port 4173), not the dev server: build again
  after a change, or the test sees the old code. `reuseExistingServer` reuses a preview already up,
  another worktree's too (Orca runs several): before `pnpm e2e`, check nothing else listens on 4173,
  else run with a config of your own (`{ ...base, use: { ...base.use, baseURL }, webServer: { … --port <n> } }`).
- **Drawings opened in a test need `order` keys** on every node (`a0`, `a1`…; `orderKey(n)` in
  `e2e/build.ts`): `readDocument` refuses a node without one rather than guessing. `building()`
  fills them in.
- **The clipboard is shared** by every browser of the run: a test that pastes from it is tagged
  `@clipboard`, and runs in `e2e/editor.e2e.ts` with the others so tagged, one after the other.
  A paste is asynchronous: wait for what it shows (the toast, the row) before checking.
- **A placeholder or a label may be found twice**: a panel's search field is in the page, inert,
  while closed, and `getByPlaceholder(/Search/)` finds every panel's. Use `exact: true`, or look
  inside the panel: `page.locator('[data-panel="layers"]').getByPlaceholder('Search the layers…')`.
- **A command of the menu bar is a `menuitem`, ticked by `.menu-check svg`**, not a `menuitemcheckbox`
  with `aria-checked` as in the lists of the 2D settings: open it with `page.locator('.menubar-item', { hasText: /^View$/ })`.
- **Clicks on the plan go where the drawing is**: positions from `drawingOnScreen(page)` (support.ts),
  after the drawing came into view. A shape with no fill is hit only on its outline: aim at an edge.
- **`page.mouse.wheel` while a button is held** sends events with `buttons` 0: code that needs to
  know a drag is in progress tracks the press itself (`pointerdown`/`pointerup`), as the canvas does.
- **A locked pointer (`requestPointerLock`) is not driven alike everywhere**: on Windows, moves from
  `page.mouse` give the right `movementX`; on Linux (CI) they jump to and from the middle of the
  window, so a value counted from them is wrong only there. Lock only where a test does not need it
  (the Alt-drag of a number locks once the pointer leaves the window, `scrub` in `ui.tsx`). To run a
  test on Linux here, WSL's Ubuntu runs Playwright's Chromium with its libraries unpacked from
  `apt-get download` into a folder on `LD_LIBRARY_PATH` (no root), against `apps/web/dist` served statically.
- **The 3D is drawn without a graphics card** in the tests and probes (SwiftShader): a picture costs a quarter of a second here, a second or more on CI, so a test is slow by the number of times it draws the 3D again; a save of a drawing with a 3D view waits for its picture (`saved()` in `levels.e2e.ts`, 30 s, not the 5 s of a bare `expect.poll`). A drag needs few `page.mouse.move` steps: each may draw the 3D again. `scripts/probes/scrub-3d.ts` times the steps of a value scrubbed in the 3D, with a CPU profile.
- **An effect that runs too late hides from key presses**: React runs the effects of a render a key caused at once, mostly, so a test pressing keys passes 9 times in 10. Cause the render from a script instead (`opencalque.run(id)` in `page.evaluate`, with `localStorage` `opencalque.debug` set by `addInitScript`), and read the DOM in a `MutationObserver` as it comes in (the palette's test in `editor.e2e.ts`).
- **Nothing to wait for but time**: prefer `expect(...).toHaveText/toHaveCount` and
  `expect.poll`; a `waitForTimeout` is only for an animation with nothing to see at its end.
- **A model's answer in pieces**: `route.fulfill` hands a whole body at once, so an answer streamed
  (server-sent events) arrives complete; to see the assistant while it writes or thinks, replace
  `window.fetch` in the page with one returning a `ReadableStream` that waits between pieces.
- **Every file calls `failOnErrors()`**: a script error or a CSP violation anywhere fails the test,
  even one the test did not look at.
- **`pnpm dev` leaves a dev build in `apps/desktop/out`**, its window pointed at a dev server since gone: `e2e/desktop.e2e.ts` then fails all its tests (no rows, nothing loaded). `pnpm build` again before `pnpm e2e`.
- **No window may come in front of the owner** (AGENTS.md): tests and probes run headless; the
  desktop app only with `OPENCALQUE_BACKGROUND=1`.
