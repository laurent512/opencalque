<h1 align="center">OpenCalque</h1>

<p align="center">
  <strong>Open-source 2D architectural editor.</strong><br>
  Floor plans and layouts with a Figma-like interface, a local CLI, and a plain JSON format made for scripts and AI agents. Free, and yours to run.
</p>

<p align="center">
  <a href="https://github.com/laurent512/opencalque/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/laurent512/opencalque?color=0d99ff"></a>
  <a href="https://www.npmjs.com/package/opencalque"><img alt="npm version" src="https://img.shields.io/npm/v/opencalque?color=0d99ff"></a>
  <a href="https://www.npmjs.com/package/opencalque"><img alt="npm downloads per month" src="https://img.shields.io/npm/dm/opencalque?color=0d99ff"></a>
  <a href="https://github.com/laurent512/opencalque/actions/workflows/ci.yml"><img alt="CI status" src="https://img.shields.io/github/actions/workflow/status/laurent512/opencalque/ci.yml?branch=main&label=CI"></a>
  <a href="https://github.com/laurent512/opencalque/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/laurent512/opencalque?style=flat&logo=github&color=0d99ff"></a>
  <a href="https://buymeacoffee.com/laurent512"><img alt="Buy Me a Coffee" src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-support-ffdd00?logo=buymeacoffee&logoColor=black"></a>
  <br>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="Runs on Windows, macOS, Linux and the web" src="https://img.shields.io/badge/runs%20on-Windows%20%C2%B7%20macOS%20%C2%B7%20Linux%20%C2%B7%20web-4b5563">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white">
  <img alt="Languages: English, French, Spanish, German, Chinese, Japanese, Korean, Turkish" src="https://img.shields.io/badge/languages-EN%20%C2%B7%20FR%20%C2%B7%20ES%20%C2%B7%20DE%20%C2%B7%20ZH%20%C2%B7%20JA%20%C2%B7%20KO%20%C2%B7%20TR-0d99ff">
  <a href="#contributing"><img alt="Contributions welcome" src="https://img.shields.io/badge/contributions-welcome-22c55e"></a>
</p>

![A kitchen drawn in OpenCalque from nothing: four walls drawn by their corners, a window and a door put in them, then from the Kitchen section of the object library a tall unit, base units, a sink, a dishwasher and a hob, given drawers below rather than a second oven, set edge to edge along the wall, the last unit stretched by its side up to the corner, and a table with chairs; the elevation of the kitchen wall put under the plan with its dimensions, where the window is raised off the worktop and made wider; then a viewpoint placed in the room, its 3D view moved beside the plan and made larger, a look around by dragging in it, and the view shaded; its prompt copied from Properties, to send with the picture to an AI image generator, and the photorealistic render that comes back pasted under the view](docs/first-look.gif)

*Calque* is French for tracing paper, and for a layer. OpenCalque is a drafting table for buildings: draw walls that join themselves, drop in doors, windows, stairs and furniture that know how to behave, name rooms and get their area, see it in elevation and in 3D, then frame it all on a sheet. It is a desktop app and a web app from the same code, and everything it saves is a file you can read.

> **Status: stable.** Covered by unit and browser tests, and a drawing saved by it stays readable by every later version. See [what changed](CHANGELOG.md) and [what is not there yet](docs/GUIDE.md#what-is-not-there-yet).

## Why a new tool

Claude or ChatGPT can already sketch a plan from a description. Why another app?

- **No single company should own every tool.** Drawings belong in an open format, in an app anyone can run, change and keep running, whichever model is in fashion.
- **Specialised work needs specialised tools.** A chatbot does not know that walls join, that a door sits in a wall and cuts it, or that a room is the space the walls leave. OpenCalque does, and holds every drawing to it.
- **Fewer tokens, better results.** The app does the drawing work: joining walls, finding rooms and their areas, drawing elevations and 3D, checking what came out wrong. The model only says what to change, in a few small operations, which is what it is good at.
- **Your own hand on the drawing.** What the model draws is ordinary walls, lines and objects: point at one to talk about it, drag it, fix it, undo it. You and the model work on the same plan, not on a picture you can only describe again.
- **Drawings to share.** A drawing is one file that anyone can open in a browser with nothing to install, or send as a PDF at scale, a DXF for another CAD program, SVG or PNG.
- **Your data stays yours.** Drawings are files on your computer. Nothing is sent anywhere unless you use the assistant, and then only to the provider you chose, which can be a model running on your own machine.

## Download

Use it in a browser, with nothing to install: **[opencalque.com](https://opencalque.com)**. Or take the desktop app from the [releases page](https://github.com/laurent512/opencalque/releases/latest):

| System | File |
| --- | --- |
| Windows | `OpenCalque-…-windows-setup.exe`, or `…-windows-portable.exe` to run without installing |
| macOS | `OpenCalque-…-mac-arm64.dmg` (Apple silicon) or `…-mac-x64.dmg` (Intel) |
| Linux | `OpenCalque-…-linux-x86_64.AppImage`, or `…-linux-arm64.AppImage` (a Raspberry Pi 4 or 5 on a 64-bit system) |

When it starts, pick **Start with the example** to get a furnished flat to take apart.

<details>
<summary>The builds are not signed: what to do the first time</summary>

- **Windows**: choose "More info", then "Run anyway".
- **macOS**: open the app once, then go to System Settings → Privacy & Security, where an "Open Anyway" button for OpenCalque appears; on macOS 14 and earlier, right-click the app and choose Open.
- **Linux**: make the AppImage executable (`chmod +x OpenCalque-*.AppImage`). AppImages need FUSE 2 (`sudo apt install libfuse2t64` on recent Ubuntu). If the app closes at once on Ubuntu 24.04 or later, start it with `--no-sandbox`.

The Windows setup and the AppImage update themselves. The macOS and Linux builds come from the same workflow as the Windows one but have not been tried on a real Mac or Linux machine by the maintainers: reports are welcome.

</details>

## Features

- **An assistant that draws with you.** Describe what you want ("a 5 × 4 m bedroom with a door on the left wall") and it draws it, through Claude, a local model with Ollama, or any OpenAI-compatible service. It knows what you have selected, so "make this wider" means what you point at; it checks its own work and looks at the result; each request is one undo.
- **Your own agents, too.** Claude Code, Codex, Cursor or any MCP client can work on the drawing open in the desktop app, each edit appearing on the canvas and undone with `Ctrl+Z`, or on drawings on disk ([how](#ai-agents)).
- **Scripting.** Every edit is a small JSON operation, the same ones the editor and the assistant use, and the command line applies them to a file, checks it, counts its quantities and prints it to PDF or PNG. Generate a plan from a survey or a spreadsheet, make the same change to fifty drawings, or print every sheet of a project from a build script. A batch is all-or-nothing and validated, so a script cannot leave a drawing broken ([how](#scripts-and-the-command-line)).
- **A plan that is a model.** Walls stay joined when you move one, doors and windows cut the walls they sit in, rooms and their areas come from the walls, and elevations, sections and 3D views are drawn from the plan and follow every change.
- **From plan to picture.** Stand somewhere on the plan and see what you would see, as lines, shaded or a depth map, then copy it with a description ready for an image model to render.
- **The drafting tools you know.** Lines, arcs, curves, dimensions, hatches, text, layers and components, sizes typed in any unit, a toolbar and panels as in Figma and every command on `Ctrl+K`. Trace over a PDF, a picture or a DXF, and lay it all out on sheets at scale.
- **Free and open.** MIT licensed, no account, no subscription, no telemetry. A drawing is plain JSON with a published schema.

Every tool and shortcut is in **[the guide](docs/GUIDE.md)**; everything the app does, and what comes next, in [FEATURES.md](docs/FEATURES.md).

## Scripts and the command line

Everything the editor does to a drawing, a script can do too. With Node 22 or later, the CLI runs from npm with nothing to install:

```sh
npx opencalque new plan.opencalque "My plan"
npx opencalque apply plan.opencalque edits.json      # a JSON array of operations
npx opencalque check plan.opencalque                 # what is wrong with it, as JSON
npx opencalque pdf plan.opencalque --out plan.pdf    # every paper as a page, at its real scale
npx opencalque png plan.opencalque --out plan.png
```

A wall is one operation:

```json
{ "op": "add_node", "node": { "type": "wall", "parent": "page_1", "a": { "x": 0, "y": 0 }, "b": { "x": 6000, "y": 0 }, "thickness": 200 } }
```

A batch is all-or-nothing and every result is validated, so a script or a model cannot leave a drawing broken. **[docs/FORMAT.md](docs/FORMAT.md)** has the file format, every command and operation, what stays stable between versions, and how to add kinds of object.

## AI agents

OpenCalque serves drawings to an agent over [MCP](https://modelcontextprotocol.io), with the tools the assistant uses: edit with operations, read, measure, check what came out wrong, and look at a picture of the result. A model with no tools can read [opencalque.com/llms.txt](https://opencalque.com/llms.txt).

**The drawing open in the desktop app**: turn on *Let agents on this computer work on the open drawing* under Preferences › AI, which gives the command to run once with the real path of your app, for Claude Code and for Codex. With Claude Code on Windows:

```sh
claude mcp add opencalque-live -- "C:\Users\you\AppData\Local\Programs\OpenCalque\OpenCalque.exe" --mcp
```

On macOS the app cannot be its own MCP server (macOS stops it when an agent's sandbox keeps it from the window server), so the command runs the npm package of the app's version instead, which needs Node 22 or later (`npx -y opencalque@<version> mcp --live`).

**Drawings on disk**, with Node 22 or later:

```sh
claude mcp add opencalque -- npx -y opencalque mcp
```

For any other MCP client (Claude Desktop, Cursor, VS Code, Gemini CLI…), the command is the app with `--mcp` (on macOS, `npx` with `-y opencalque mcp --live`), or `npx` with `-y opencalque mcp`. Give the agent absolute paths. Edits to the open drawing appear on the canvas and are undone with `Ctrl+Z`; edits to a file are written at once, so do not have the app and an agent work on the same file ([more](docs/FORMAT.md#agents-a-file-or-the-open-drawing)). While it is on, the desktop app listens on this computer only, behind a token kept in `.opencalque/bridge.json` in your home folder: turn it off when you are not using it.

## The assistant and your data

The assistant (`Ctrl+J`) works with Claude (an API key, or in the desktop app the Claude Code CLI signed in on your computer), a local model through Ollama (in a browser, Ollama must be told to accept the page with `OLLAMA_ORIGINS`), or any service that speaks the OpenAI chat-completions format with tool calling.

- When you send a request, the drawing goes to the provider you chose as JSON, with what you have selected. Imported pictures are left out unless the assistant asks to look at one. Pictures you attach are sent with their message, and so is a picture of the drawing when the assistant asks for one to check its work.
- An API key is stored on your computer and sent only to its provider; the desktop app has the system encrypt it, a browser cannot.
- The desktop app asks once before the assistant reaches a service that is not on your computer. Conversations stay on your computer until you delete them.
- Nothing is sent anywhere unless you use the assistant or let an agent in. The rest of the app works offline.

## Run from source

Requires [Node](https://nodejs.org) 22 or newer and [pnpm](https://pnpm.io) 9.

```sh
git clone https://github.com/laurent512/opencalque.git
cd opencalque
pnpm install
pnpm dev          # the desktop app, with hot reload
pnpm dev:web      # the same editor in a browser
pnpm test         # unit tests (Vitest)
pnpm e2e          # build the web app and drive it in a browser (Playwright)
pnpm dist         # the installer for the system you are on, in apps/desktop/dist
```

## Contributing

Issues and pull requests are welcome. Start with [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the design, the rules that keep the model open (documents change only through operations, the core has no UI), and how a version is released. [`AGENTS.md`](AGENTS.md) holds the same rules in short for AI coding agents (Claude Code reads it through `CLAUDE.md`).

Good first contributions: a component library for your trade, a translation, an extension written as data ([how](docs/FORMAT.md#the-warehouse)), or one of the things [not there yet](docs/GUIDE.md#what-is-not-there-yet).

## Star history

<a href="https://www.star-history.com/?repos=laurent512%2Fopencalque&type=date&legend=top-left">
  <img alt="OpenCalque's GitHub stars over time" src="https://api.star-history.com/svg?repos=laurent512/opencalque&type=date&legend=top-left">
</a>

## License

[MIT](LICENSE). The software and fonts of others that the app includes are listed with their licences in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt), also shown in the app under About › Licences.
