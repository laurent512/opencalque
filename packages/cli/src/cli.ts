#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import {
  applyEdit,
  applyOps,
  checkDrawing,
  createDocument,
  describeDrawing,
  drawingGuide,
  dxfOps,
  newId,
  nodeTypes,
  nodeTypeSchema,
  pagesOf,
  planOfPage,
  parseOps,
  problemsMadeBy,
  quantities,
  readDocument,
  serializeDocument,
  toDXF,
  svgScale,
  toSVG,
  TRADES,
  tradeSheetOps,
  type Document,
  toPDF,
  pdfFontCharacters,
  pdfFontNames,
  unknownProperties,
} from '@opencalque/core'
import { standardRegistry } from '@opencalque/warehouse'
import { FONTS } from './fonts'
import { liveBackend, serve } from './mcp'
import { fileBackend } from './mcp-files'
import { renderPng } from './render'
import { publishedSchemas } from './schemas'

const USAGE = `opencalque <command>

  new <file> [name] [--force]  Create an empty document (--force replaces an existing file)
  validate <file>              Check that a file is a valid document; lists what opening it would repair
  describe <file>              Print a JSON summary: pages, layers, components, object counts
  check <file> [--page <id>]   List what is wrong with the drawing as JSON (rooms that do not close,
                               walls drawn twice, doors outside a wall); exits 1 if anything is
  quantities <file> [--page <id>]
                               Print what a page holds as JSON: rooms and their areas, walls, doors, objects
  apply <file> <ops.json>      Apply a JSON array of operations and save the file; warns of what they left wrong
  import <file> <drawing.dxf>...
                               Add each DXF as a page of the drawing, which is created when it does
                               not exist. A DXF laid out as a sheet comes in as its paper.
  sheet <trade> <file> [--page <id>] [--format <A3>] [--scale <50>] [--title <text>] [--keep-layers]
                               Add the sheet to hand a craftsman (electrician, lighting, heating, kitchen,
                               plumber, interior, landscape, architect, client) as a page: the plan seen
                               through its layers, a legend, the quantities by room. The trade's objects
                               are first put on its layer, unless --keep-layers
  svg <file> [--page <id>] [--out <file.svg>]
                               Render a page (default: the first) to SVG
  png <file> [--page <id>] [--size <pixels>] [--out <file.png>]
                               Draw a page as a picture, 2000 pixels on its longer side unless told otherwise
  pdf <file> [--out <file.pdf>] Export every paper as a page of a PDF, at its real size and scale
  dxf <file> [--page <id>] [--out <file.dxf>]
                               Export a page to DXF for other CAD programs
  schema [--out <dir>]         Print or write the JSON Schemas of documents, operations and extensions written as data
  guide [--type <type>]        Print how drawings are stored and edited, written for an AI agent, or
                               the JSON Schema of one type of node
  mcp [<file>] [--live]        Serve the drawing tools to an AI agent over MCP (stdin and stdout): a file,
                               one the agent opens, or with --live the drawing open in the desktop app
  --version                    Print the version
`

const VERSION: string = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version

// What reads the output stopped reading (`opencalque schema | head`): there is no one left to tell, so stop as Unix tools do.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EPIPE') throw error
  process.exit(0)
})

// The built-in extension and those that ship with the app, so that what the editor draws is drawn here too.
const registry = standardRegistry()
const args = process.argv.slice(2)

function flag(name: string): string | undefined {
  const i = args.indexOf(`--${name}`)
  if (i === -1) return undefined
  return args.splice(i, 2)[1]
}

/** Whether a flag that takes no value was given; it is taken out of the arguments. */
function toggle(name: string): boolean {
  const i = args.indexOf(`--${name}`)
  if (i === -1) return false
  args.splice(i, 1)
  return true
}

/** What `read` had to put right in the files it read, to say before anything else. */
const repaired: string[] = []

/** Reads a drawing, putting right what would stop it from being edited (see repairDocument), and noting what was. */
function read(file: string): Document {
  const { doc, repairs } = readDocument(JSON.parse(readFileSync(file, 'utf8')))
  for (const repair of repairs) {
    repaired.push(repair)
    console.error(`warning: ${file}: ${repair}`)
  }
  return doc
}

const describe = (doc: Document) => ({ ...describeDrawing(doc), parametricKinds: [...registry.parametric.values()].map(({ kind, label, params }) => ({ kind, label, params })) })

async function main(): Promise<void> {
  const out = flag('out')
  const page = flag('page')
  const size = flag('size')
  const type = flag('type')
  const force = toggle('force')
  const live = toggle('live')
  const format = flag('format')
  const scaleAsked = flag('scale')
  const title = flag('title')
  const keepLayers = toggle('keep-layers')
  if (toggle('version')) return void console.log(VERSION)
  if (toggle('help') || toggle('h')) return void process.stdout.write(USAGE)
  const [command, file, extra] = args
  switch (command) {
    case 'new':
      if (!file) throw new Error('Give the name of the file to create.')
      if (existsSync(file) && !force) throw new Error(`${file} already exists. Add --force to replace it with an empty drawing.`)
      writeFileSync(file, serializeDocument(createDocument(extra)))
      return
    case 'validate':
      read(file)
      // A file that had to be put right to open is readable, but not as it should be.
      if (repaired.length > 0) {
        console.log(`${file} opens, but ${repaired.length} problem${repaired.length === 1 ? ' was' : 's were'} repaired (listed above). Applying any operation, or saving it from the app, writes the repaired drawing.`)
        process.exitCode = 1
      } else console.log('OK')
      return
    case 'describe':
      console.log(JSON.stringify(describe(read(file)), null, 2))
      return
    case 'apply': {
      const ops = parseOps(JSON.parse(readFileSync(extra, 'utf8')))
      const doc = read(file)
      const after = applyEdit(doc, ops, registry).doc
      writeFileSync(file, serializeDocument(after))
      for (const warning of unknownProperties(doc, ops)) console.error(`warning: not a property of the format, kept but without effect: ${warning}`)
      for (const problem of problemsMadeBy(doc, after, registry)) console.error(`warning: ${problem.message}`)
      console.log(`Applied ${ops.length} operations`)
      return
    }
    case 'check': {
      const problems = checkDrawing(read(file), registry, page ? [page] : undefined)
      console.log(JSON.stringify(problems, null, 2))
      if (problems.length > 0) process.exitCode = 1
      return
    }
    case 'quantities': {
      const doc = read(file)
      console.log(JSON.stringify(quantities(doc, page ?? pagesOf(doc)[0].id, registry), null, 2))
      return
    }
    case 'import': {
      const sources = args.slice(2)
      if (!file || sources.length === 0) throw new Error('Give the drawing, then the DXF files to add to it.')
      const fresh = !existsSync(file)
      let doc = fresh ? createDocument(basename(file, extname(file))) : read(file)
      const texts = sources.map((source) => readFileSync(source, 'utf8'))
      // A file names its pictures from the folder it is in.
      const picture = (source: string) => (path: string) => {
        const found = join(dirname(source), path)
        const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }[extname(found).toLowerCase()]
        if (!mime || !existsSync(found)) return undefined
        const data = readFileSync(found)
        return { mime, data: data.toString('base64'), ...(mime === 'image/png' ? { width: data.readUInt32BE(16), height: data.readUInt32BE(20) } : {}) }
      }
      // A sheet that shows nothing at a scale of its own takes the scale of the others, so that the pages go together.
      const scales = texts.map((text) => dxfOps(doc, pagesOf(doc)[0].id, text).sheet?.scale).filter((scale) => scale !== undefined && scale !== 1)
      const scale = scales.sort((a, b) => scales.filter((s) => s === b).length - scales.filter((s) => s === a).length)[0]
      sources.forEach((source, i) => {
        const id = fresh && i === 0 ? pagesOf(doc)[0].id : newId('page')
        if (!doc.nodes[id]) doc = applyOps(doc, [{ op: 'add_node', node: { type: 'page', id, parent: null } }])
        const result = dxfOps(doc, id, texts[i], { picture: picture(source), scale })
        // The page is named after the sheet when the file is one, after the file otherwise.
        doc = applyOps(doc, [{ op: 'update_node', id, patch: { name: result.sheet?.name || basename(source, extname(source)) } }, ...result.ops])
        console.log(`${source}: ${result.added} objects${result.sheet ? `, a sheet at 1:${result.sheet.scale}` : ''}${result.skipped ? `, ${result.skipped} left out` : ''}`)
      })
      writeFileSync(file, serializeDocument(doc))
      return
    }
    case 'sheet': {
      // opencalque sheet electrical plan.opencalque: the trade first, as it is said.
      const [trade, drawing] = [file, extra]
      if (!trade || !drawing) throw new Error(`Give the trade, then the drawing: opencalque sheet electrical plan.opencalque. Trades: ${TRADES.map((t) => t.id).join(', ')}.`)
      const doc = read(drawing)
      const sheet = tradeSheetOps(doc, registry, { trade, page, format, scale: scaleAsked === undefined ? undefined : Number(scaleAsked), title, tidy: keepLayers ? false : undefined })
      writeFileSync(drawing, serializeDocument(applyEdit(doc, sheet.ops, registry).doc))
      const { ops: _, ...made } = sheet
      console.log(JSON.stringify(made, null, 2))
      if (made.shared.length > 0) console.error(`warning: the sheet shows the layers ${made.shared.join(', ')}, which also hold objects of other trades.`)
      if (made.overflows) console.error('warning: the plan does not fit on the sheet at the smallest scale tried: give a larger --format.')
      return
    }
    case 'svg': {
      const doc = read(file)
      // At a size on paper, the scale of the page's sheets, as the editor saves it.
      const of = page ?? planOfPage(doc, pagesOf(doc)[0].id)
      const svg = toSVG(doc, of, registry, { scale: svgScale(doc, of) })
      if (out) writeFileSync(out, svg)
      else process.stdout.write(svg)
      return
    }
    case 'png': {
      const doc = read(file)
      const pixels = size === undefined ? 2000 : Number(size)
      if (!(pixels >= 16 && pixels <= 16000)) throw new Error('--size is a number of pixels from 16 to 16000.')
      const { png } = renderPng(toSVG(doc, page ?? planOfPage(doc, pagesOf(doc)[0].id), registry), pixels)
      if (out) writeFileSync(out, png)
      else process.stdout.write(png)
      return
    }
    case 'pdf': {
      const doc = read(file)
      // Letters the standard PDF fonts lack are printed in the fonts the app ships; Chinese
      // characters in their Japanese or Korean forms when the drawing has kana or Hangul.
      const characters = pdfFontCharacters(doc, registry)
      // The package on npm carries Noto Sans, Thai, Arabic and Hebrew, not the fonts of Chinese, Japanese and Korean (fonts.ts): without them, those letters are left out.
      const files = characters.length === 0 ? [] : pdfFontNames(characters).map((name) => join(FONTS, `${name}-Regular.ttf`))
      // NotoSansSC is asked for whenever Noto Sans might lack a letter; only Chinese, Japanese and Korean need it.
      const asian = characters.some((char) => /[⺀-鿿가-힯豈-﫿＀-￯]/.test(char))
      for (const missing of asian ? files.filter((font) => !existsSync(font)) : []) console.error(`warning: ${basename(missing)} is not installed, so the letters it holds are left out. A checkout of OpenCalque or the desktop app has it.`)
      const fonts = files.filter((font) => existsSync(font)).map((font) => new Uint8Array(readFileSync(font)))
      const pdf = toPDF(doc, registry, undefined, { fonts })
      if (out) writeFileSync(out, pdf)
      else process.stdout.write(pdf)
      return
    }
    case 'dxf': {
      const doc = read(file)
      const dxf = toDXF(doc, page ?? planOfPage(doc, pagesOf(doc)[0].id), registry)
      if (out) writeFileSync(out, dxf)
      else process.stdout.write(dxf)
      return
    }
    case 'schema': {
      for (const [name, schema] of Object.entries(publishedSchemas())) {
        const json = JSON.stringify(schema, null, 2) + '\n'
        if (out) {
          mkdirSync(out, { recursive: true })
          writeFileSync(join(out, name), json)
        } else process.stdout.write(json)
      }
      return
    }
    case 'guide': {
      if (type === undefined) return void console.log(drawingGuide(registry, { schema: false }))
      const schema = nodeTypeSchema(type)
      if (!schema) throw new Error(`There is no type of node "${type}". The types are ${nodeTypes().join(', ')}.`)
      return void console.log(JSON.stringify(schema, null, 2))
    }
    case 'mcp':
      if (live && file) throw new Error('Give a file, or --live for the drawing open in the app, not both.')
      return serve(live ? liveBackend() : fileBackend(file, registry), registry, VERSION)
    default:
      process.stdout.write(USAGE)
      process.exitCode = command ? 1 : 0
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
