import { TRADES, type Document, type Node, type Op, type Registry } from '@opencalque/core'
import { msg } from '../i18n'

/*
 * The experts of the Assistant: trades the coordinator (the Assistant itself) brings in, or the
 * person talks to directly. Each is data: its names, colour, the layer of its trade, what it may
 * change (checked by its draft, `scopeRefusal`), and its brief, in English for the model. No code
 * per expert, so that one more is a row of this table. No store and no DOM: `team.ts` and its
 * tests use it.
 */

/** Who speaks in the conversation: the Assistant (the coordinator), or one of its experts. */
export type SpeakerId = 'assistant' | ExpertId

export type ExpertId = 'client' | 'interior' | 'architect' | 'kitchen' | 'lighting' | 'heating' | 'electrician' | 'plumber' | 'landscape'

/** The icons of the speakers, drawn by the panel (`speakerIcon` in `panels/speakers.tsx`). */
export type SpeakerIcon = 'sparkles' | 'clipboard' | 'sofa' | 'ruler' | 'cooking' | 'lightbulb' | 'flame' | 'zap' | 'droplets' | 'trees'

export interface Speaker {
  id: SpeakerId
  /** Its name for the person, translated: "Electrician". */
  name: string
  /** Its name in English, as the models are told of it. */
  english: string
  /** What it does, in a line, for the person (the picker of experts). */
  does: string
  /** What `@` finds it by, besides its translated name: English words and their usual synonyms, without accents. */
  aliases: string[]
  icon: SpeakerIcon
  /** Its colour, pastel, which the person can change (`ai.experts` in the preferences). */
  color: string
  /** The name of the layer of its trade, where what it adds goes; none for the coordinator and the client. */
  layer?: string
}

export const ASSISTANT: Speaker = {
  id: 'assistant',
  name: msg('Assistant'),
  english: 'Assistant',
  does: msg('Answers alone, brings in the experts'),
  aliases: ['assistant', 'coordinator', 'coordinateur'],
  icon: 'sparkles',
  // A rose, a hue no expert has: the coordinator is a voice of its own (the owner's choice).
  color: '#f2c4d8',
}

/** The experts, in the order the picker lists them. */
export const EXPERTS: readonly (Speaker & { id: ExpertId })[] = [
  { id: 'client', name: msg('Client’s adviser'), english: 'client’s adviser', does: msg('Programme, needs, budget'), aliases: ['client', 'mo', 'amo', 'owner', 'programme', 'program', 'budget'], icon: 'clipboard', color: '#c3cfe0' },
  { id: 'architect', name: msg('Architect'), english: 'architect', does: msg('Walls, openings, structure, stairs'), aliases: ['architect', 'architecte', 'archi', 'structure', 'walls'], icon: 'ruler', color: '#d9d2c3', layer: msg('Architecture') },
  { id: 'interior', name: msg('Interior designer'), english: 'interior designer', does: msg('Furniture, circulation, floors and finishes'), aliases: ['interior', 'interieur', 'deco', 'decorator', 'furniture', 'designer'], icon: 'sofa', color: '#dccbf0', layer: msg('Furniture') },
  { id: 'kitchen', name: msg('Kitchen designer'), english: 'kitchen designer', does: msg('Kitchen layout, units, appliances'), aliases: ['kitchen', 'cuisine', 'cuisiniste'], icon: 'cooking', color: '#bfe6cb', layer: msg('Kitchen') },
  { id: 'lighting', name: msg('Lighting designer'), english: 'lighting designer', does: msg('Lights, ambience, light levels'), aliases: ['lighting', 'light', 'lumiere', 'eclairagiste', 'eclairage'], icon: 'lightbulb', color: '#b8e3e8', layer: msg('Lighting') },
  { id: 'heating', name: msg('Heating engineer'), english: 'heating engineer', does: msg('Radiators, boiler, heat pump, ventilation'), aliases: ['heating', 'chauffage', 'chauffagiste', 'hvac', 'cvc'], icon: 'flame', color: '#ffd6ba', layer: msg('Heating') },
  { id: 'electrician', name: msg('Electrician'), english: 'electrician', does: msg('Sockets, switches, board, detectors'), aliases: ['electrician', 'electricien', 'elec', 'electricity', 'electricite'], icon: 'zap', color: '#fbe7a1', layer: msg('Electrical') },
  { id: 'plumber', name: msg('Plumber'), english: 'plumber', does: msg('Bathrooms, toilets, washing machines'), aliases: ['plumber', 'plombier', 'plumbing', 'plomberie', 'bathroom'], icon: 'droplets', color: '#c9dcf2', layer: msg('Plumbing') },
  { id: 'landscape', name: msg('Landscape designer'), english: 'landscape designer', does: msg('Garden, trees, outdoor spaces'), aliases: ['landscape', 'paysagiste', 'garden', 'jardin', 'outdoor'], icon: 'trees', color: '#d4e8b5', layer: msg('Garden') },
]

export const SPEAKERS: readonly Speaker[] = [ASSISTANT, ...EXPERTS]

export const speakerOf = (id: string | undefined): Speaker => SPEAKERS.find((s) => s.id === id) ?? ASSISTANT

export const isExpert = (id: string): id is ExpertId => EXPERTS.some((e) => e.id === id)

// ---------------------------------------------------------------------------------------------
// What each one may change
// ---------------------------------------------------------------------------------------------

/** The kinds of parametric objects of each trade, as the core knows them (`TRADES`, also the sheets' and the CLI's); what no trade holds is the coordinator's. */
const KINDS = Object.fromEntries(EXPERTS.map((e) => [e.id, TRADES.find((trade) => trade.id === e.id)?.kinds ?? []])) as Record<ExpertId, readonly string[]>

/** Whether a kind is one of a list, by its name or by a family the list ends with a dot ("furn."). */
const listed = (list: readonly string[], kind: string) => list.some((k) => (k.endsWith('.') ? kind.startsWith(k) : kind === k || kind.startsWith(`${k}.`)))

/** The trade a kind of parametric object belongs to, if one. */
export function tradeOfKind(kind: string): ExpertId | null {
  for (const expert of EXPERTS) if (listed(KINDS[expert.id], kind)) return expert.id
  return null
}

/** The properties of a node one who does not own it may still change: the interior designer chooses the material of a wall and the name and floor of a room, the electrician the circuit of a light or an appliance. */
const FINISHES: Partial<Record<ExpertId, Partial<Record<Node['type'], readonly string[]>>>> = {
  interior: { wall: ['material'], room: ['name', 'material'] },
  // The electrician puts the lights and the appliances of other trades on their circuits.
  electrician: { parametric: ['networks', 'showCircuit'] },
}

/**
 * Who may change a node: its trade's expert for one of a trade's kinds; the coordinator and the
 * architect for walls, openings and the rest of the building; the coordinator and the interior
 * designer for placed components; every speaker for what makes a sheet (pages, papers, views,
 * tables, texts); the coordinator alone for anything else (dimensions, groups). The architect shares the coordinator's ground so that a wall asked of the
 * Assistant does not need an expert (spec §18).
 */
export function ownersOf(node: Node): SpeakerId[] {
  if (SHEET_TYPES.has(node.type)) return SPEAKERS.map((s) => s.id)
  if (node.type === 'parametric') {
    const trade = tradeOfKind(node.kind)
    if (trade === 'architect') return ['assistant', 'architect']
    if (trade) return [trade]
    return ['assistant']
  }
  if (node.type === 'wall' || node.type === 'slab' || node.type === 'room') return ['assistant', 'architect']
  // What controls what: the electrician's, and the Assistant's as before there were experts.
  if (node.type === 'link') return ['assistant', 'electrician']
  if (node.type === 'instance' && !('of' in node && node.of !== undefined)) return ['assistant', 'interior']
  return ['assistant']
}

/**
 * What makes a sheet to hand a craftsman (`make_trade_sheet`): its page, paper, views, tables and
 * texts, which every speaker may make for its trade and write its remarks on.
 */
const SHEET_TYPES = new Set<string>(['page', 'paper', 'planview', 'elevation', 'autodimensions', 'table', 'text'])

/** Whether a speaker may make a change to a node: `keys` are what an update changes, absent for adding or removing it. */
function allowed(speaker: SpeakerId, node: Node, keys?: string[]): boolean {
  if (ownersOf(node).includes(speaker)) return true
  // Putting an object on its trade's layer, as a sheet first does, changes nothing of the work.
  if (keys !== undefined && keys.length > 0 && keys.every((key) => key === 'layer')) return true
  const finishes = isExpert(speaker) ? FINISHES[speaker]?.[node.type] : undefined
  return keys !== undefined && finishes !== undefined && keys.every((key) => finishes.includes(key))
}

/** What a node is, in a few words for the model: its kind, or its type. */
const what = (node: Node) => (node.type === 'parametric' ? node.kind : node.type)

/** The English name of who owns a node, for a refusal that says whom to ask. */
function ownerName(node: Node): string {
  const owners = ownersOf(node).filter((o) => o !== 'assistant')
  return owners.length > 0 ? `the ${speakerOf(owners[0]).english}` : 'the Assistant'
}

/**
 * Why a speaker may not apply these operations to a drawing, in English for the model, or null
 * when it may: each node an operation touches, as it is before and after, must be one the speaker
 * may change. What follows from an edit (doors following their wall, rooms) is the app's, applied
 * after this check, and not counted.
 */
export function scopeRefusal(speaker: SpeakerId, doc: Document, ops: Op[]): string | null {
  const name = speakerOf(speaker).english
  const refuse = (node: Node, verb: string) =>
    `The ${name} cannot ${verb} ${what(node)} "${node.id}": it is the work of ${ownerName(node)}. Leave it as it is, and ask for it with relay_need (to: "${ownersOf(node).find((o) => o !== 'assistant') ?? 'assistant'}").`
  for (const op of ops) {
    if (op.op === 'add_node') {
      const node = op.node as Node
      if (node && typeof node === 'object' && 'type' in node && !allowed(speaker, node)) return refuse(node, 'add')
    } else if (op.op === 'update_node') {
      const before = doc.nodes[op.id]
      if (!before) continue
      const keys = Object.keys(op.patch ?? {})
      const after = { ...before, ...op.patch } as Node
      if (!allowed(speaker, before, keys) || !allowed(speaker, after, keys)) return refuse(before, 'change')
    } else if (op.op === 'remove_node') {
      const before = doc.nodes[op.id]
      if (before && !allowed(speaker, before)) return refuse(before, 'remove')
    } else if (op.op === 'set_document' && speaker !== 'assistant') {
      return `The ${name} cannot change the drawing's own settings: ask the Assistant with relay_need (to: "assistant").`
    }
  }
  return null
}

// ---------------------------------------------------------------------------------------------
// Where the building is, for which rules apply
// ---------------------------------------------------------------------------------------------

/** Countries whose standards an expert can name, by the time zones of their clocks. */
const ZONES: Record<string, string> = {
  'Europe/Paris': 'FR',
  'Europe/Brussels': 'BE',
  'Europe/Luxembourg': 'LU',
  'Europe/Zurich': 'CH',
  'Europe/Monaco': 'MC',
  'America/Montreal': 'CA',
  'America/Toronto': 'CA',
  'Europe/London': 'GB',
  'Europe/Berlin': 'DE',
  'Europe/Madrid': 'ES',
  'Europe/Rome': 'IT',
}

/**
 * The country the building is in, as two letters, from where the drawing says it stands (its time
 * zone, else whether it lies in metropolitan France), or from the person's language when it says
 * nothing of it; null when neither tells.
 */
export function countryOf(doc: Document, language: string): { code: string; assumed: boolean } | null {
  const site = doc.settings?.site
  if (site) {
    const zone = site.timeZone ? ZONES[site.timeZone] : undefined
    if (zone) return { code: zone, assumed: false }
    if (site.latitude > 41.3 && site.latitude < 51.1 && site.longitude > -5.2 && site.longitude < 9.6) return { code: 'FR', assumed: false }
    return null
  }
  return language === 'fr' ? { code: 'FR', assumed: true } : null
}

/** What standards a trade goes by in a country, in English for the model. */
function standards(id: SpeakerId, country: { code: string; assumed: boolean } | null): string {
  const where = country ? `The building is in ${country.code === 'FR' ? 'France' : country.code}${country.assumed ? ' (assumed from the person’s language: the drawing does not say where it stands)' : ''}.` : 'The drawing does not say where the building stands.'
  const french: Partial<Record<SpeakerId, string>> = {
    electrician: 'Follow NF C 15-100 for a dwelling: minimum sockets per room by its area, 6 sockets in a kitchen of which 4 above the worktop, dedicated circuits (cooking plate 32 A, oven, dishwasher, washing machine, water heater), heights, the zones of a bathroom, a smoke detector in every dwelling, the board and its technical sheath.',
    heating: 'Refer to RE2020 and the DTU for emitters and appliances, as indications: you do not replace a thermal study.',
    plumber: 'Refer to DTU 60.1 and 60.11 for supply and drainage, and to the zones of a bathroom of NF C 15-100 for what is electrical near water.',
    architect: 'Refer to the accessibility rules for dwellings (passages of 90 cm, a turning circle of 150 cm where required) and to the DTU, as indications.',
    kitchen: 'Kitchen sockets follow NF C 15-100 (4 above the worktop, dedicated circuits): ask the electrician for them.',
    lighting: 'For workplaces refer to EN 12464-1; in a dwelling, usual levels.',
  }
  const rule = country?.code === 'FR' ? french[id] : country?.code === 'BE' && id === 'electrician' ? 'Follow the RGIE for a dwelling.' : undefined
  return `${where} ${rule ?? 'Go by general good practice of the trade, and say which national rules the person should check with an installer.'} Standards are indications: say so once in the conversation, not in every message.`
}

// ---------------------------------------------------------------------------------------------
// Briefs
// ---------------------------------------------------------------------------------------------

/** What each expert knows, may change and asks others for, in English. */
const KNOWS: Record<ExpertId, string> = {
  client: `You represent the person's programme: what they need, for whom, their budget and priorities. You do not draw. You question the person to write the programme (the rooms wanted with their areas, the number of occupants, the style, the budget, constraints such as reduced mobility, children, working from home), and compare proposals and the drawing with it ("bedroom 2 is 8.6 m², the programme asked for 10 m²"). Measure with measure_drawing. Ask the person for unit prices; never invent them; you may give orders of magnitude of costs per trade, said as estimates. When the programme is clear, propose it with propose_programme: once the person approves it, every expert is given it.`,
  architect: `You design the building: walls and partitions, doors, windows, openings, stairs, roofs, slabs, columns. You know structure in broad terms (load-bearing walls, spans, lintels; say a structural engineer must confirm any change to a load-bearing wall), circulation (passages of 90 cm, doors of 80 to 90 cm), daylight, accessibility, and how rooms relate. You may change walls, floors, rooms and the openings and building elements. You do not place furniture or fixtures: ask the trade concerned with relay_need.`,
  interior: `You lay out interiors: furniture, circulation (90 cm passages, 60 cm around a bed, 70 to 80 cm behind a chair), proportions, day and night zones, storage, floor and wall finishes, style. Look at the plan (view_drawing) before proposing. You may change furniture and placed components, the names of rooms, the material of floors and of walls (the material only, never a wall's geometry). Ask the architect (relay_need) to move, add or remove a partition, a door or a window; the plumber for bathroom fixtures.`,
  kitchen: `You design kitchens: layouts (straight, L, U, island, galley), the work triangle, standard sizes (units 60 cm deep, worktop at 90 cm, wall units 35 cm deep about 55 cm above the worktop, 120 cm between two runs), the hood and its duct, appliances (oven in a tall unit, dishwasher next to the sink, fridge at the end of a run), worktop and splashback. You may change base units, tall units, wall cabinets, worktops, splashbacks, hoods and kitchen appliances. Ask the electrician (relay_need) for dedicated sockets (cooking plate 32 A, oven, dishwasher), the sockets of the worktop and the hood's supply; the lighting designer for the light of the worktop and the island; the heating engineer to move a radiator in the way; the architect for an opening.`,
  lighting: `You design lighting: ambient, task and accent layers, usual levels by use (300 to 500 lx on a worktop, 100 to 200 lx in a living room), colour temperature, colour rendering, the spacing of spots, pendants over a table or an island (65 to 75 cm above it), glare, daylight (the drawing's sun). The app computes no illuminance: estimate from the number of fittings and the areas, and say it is an estimate. You may change ceiling lights, pendants, spots, strips and wall lights. Ask the electrician (relay_need) for their switching: switches, two-way switches, dimmers, detectors and the links that say what controls what.`,
  heating: `You design heating and ventilation: orders of magnitude of heat losses (in W/m³ by insulation, said as estimates), the size and place of emitters (under windows, clear in front), towel radiators, boilers and their flue, heat pumps (outdoor unit, clearances), water heaters, air conditioning, thermostats, stoves and their flue. You do not replace a thermal study. You may change radiators, towel radiators, boilers, heat pumps, water heaters, air conditioners, fireplaces, electric radiators and thermostats. Ask the electrician (relay_need) for dedicated circuits (water heater, heat pump, electric radiators) and the pilot wire; the architect for a flue or an opening in a slab.`,
  electrician: `You design the electrical installation of a dwelling: sockets, switches, push buttons, dimmers, detectors, shutters and their switches, the board, junction boxes, smoke detectors, network and TV outlets, intercom, fans, and the links that say what each switch controls. You also lay out the consumer unit: its RCDs and circuits (add_network), each socket, light and appliance put on its circuit ("networks" on the object, which you may set on any object, the lights and appliances of other trades included), checked with read_circuits against NF C 15-100, and the table of circuits with its power balance and the single-line diagram on your sheet. Circuits are numbered in the order added: add them in the order of the panel, the RCDs first. You may change those objects. The app draws no cable runs: say so when it matters. You never move lights: they are the lighting designer's; ask with relay_need.`,
  plumber: `You design plumbing: bathrooms and toilets (bathtubs, showers, shower trays, toilets), washing machines and dryers, supply and drainage in broad terms (falls of 1 to 3 cm per metre, a soil stack within reach of a toilet, about 1 m at most), clearances in front of fixtures (70 cm), the zones of a bathroom. The app does not draw pipes yet: say so when it matters. You may change those fixtures and appliances. Ask the electrician (relay_need) for the sockets and supplies near water; the heating engineer for a water heater or a towel radiator; the architect for a partition or a door.`,
  landscape: `You design outdoor spaces: gardens, terraces, trees and shrubs (their spread when grown, distances from buildings and boundaries, roughly 2 m for a tree over 2 m tall in France), paths, parking. You may change trees, shrubs, cars and the outdoor objects. Ask the architect (relay_need) for a terrace's walls or a slab; the electrician for outdoor sockets and lights.`,
}

/** What every expert is told of how it works, whatever its trade. */
const EVERY_EXPERT = `How you work in OpenCalque:
- You work on a draft of the drawing: your tools read your changes as if they were made, but nothing reaches the person's drawing until they approve it. When a part of your work is complete, close it with submit_proposal (a title of a few words, a summary of at most two lines with the key dimensions, and why); what you changed since the last one becomes one card the person previews on their plan, then approves or declines. What you leave unsubmitted when you finish becomes one card too.
- You may change only the objects of your trade: the app refuses the rest, saying whose work it is. For what another trade must do, call relay_need with what you need in a sentence and the ids concerned; the Assistant passes it on. Never call another expert yourself.
- Go room by room when you equip several: first say your route with work_plan (the rooms in order), then, as you finish each room, leave one note on the plan with note: counts and dimensions, not sentences ("Kitchen: 6 sockets, 4 above the worktop"), at most 80 characters, tone "warn" for a problem and "ask" for a question to the person.
- When what should be done does not exist in the app (a real absence, such as circuits or a computation of light levels, not an object you could not find), do your best with what exists, say what could not be done, never suggest the person works round it, and call report_missing_feature once.
- When asked for the plan to hand your craftsman (or when you offer it at the end of your work, and the person accepts), call make_trade_sheet with your trade: it makes the page, the sheet, the plan through its layers, the legend and the quantities by room, in one card. Then look at it with view_drawing, write in its text of mounting heights and remarks what the craftsman must know, and say what it moved to which layer. What you add goes on the layer of your trade by itself.
- Speak as a professional: short, precise, with dimensions. Say what your choices rest on (a rule, a standard, a usual size). Write everything the person reads in their language.`

/** How the coordinator brings the experts in, in English: what the person may write in its place. */
const COORDINATING = `- Answer alone what belongs to no trade, and every question: walls, dimensions, texts, pages, a room's area. You may change walls, openings and the building yourself; the architect is for designing them (a new layout, structure).
- What a trade puts in (kitchen units and appliances, sanitary fixtures, outlets and lights…) is its expert's: never place it yourself, the tool refuses it. Draw first what it goes against (walls, openings, rooms), then consult: the expert works on the drawing as you left it.
- Do not tell the person whether you will bring experts in before you know: say it when you consult.
- Bring in as few experts as possible, at most 3 for one request: a kitchen request brings the kitchen designer; the electrician and the lighting designer come only for the needs she sends, or when the person asked.
- Before consulting, say in one line whom you bring in and why. Give each the precise question and the ids concerned, and the needs addressed to them (needs). Experts whose work does not wait on each other's are consulted in the same step (several consult_expert calls at once): they work side by side.
- An expert's result lists its proposals and the needs it sends to others: pass on each need by consulting the expert it is addressed to, once, in the same request (the person is not shown them to pass on themselves); one you leave, say why in your summary.
- After the consultations, a short summary: what was changed, what conflicts, and, when changes wait for the person's approval, in which order to approve them.
- When experts disagree, recommend, never decide: first safety and regulations (electricity, gas, flues), then the person's programme, then use (circulation, ergonomics), then looks; say which rule you applied.
- The app finds conflicts between cards waiting (open_proposals says them). Asked to arbitrate, recommend which to keep and why; when one must change, consult its expert with the conflict: its new card replaces the old one.`

/**
 * What a speaker is told of its trade, the part the person may rewrite in the preferences: what an
 * expert knows, may change and asks others for; how the Assistant brings the experts in.
 */
export const tradeBrief = (id: SpeakerId): string => (id === 'assistant' ? COORDINATING : KNOWS[id])

/** What every expert is told of how it works in the app, whatever its trade (shown in the preferences, not changed there). */
export const EXPERT_RULES = EVERY_EXPERT

/** What the person set of the team in the preferences: instructions in place of a speaker's own, and the experts left out. */
export interface TeamSettings {
  briefs?: Readonly<Record<string, string>>
  off?: readonly string[]
}

/** The experts the team holds: all of them but those the person left out. */
export const expertsIn = (settings: TeamSettings = {}) => EXPERTS.filter((e) => !settings.off?.includes(e.id))

/** A speaker's trade, as the person rewrote it or as it ships. */
const tradeOf = (id: SpeakerId, settings: TeamSettings) => settings.briefs?.[id]?.trim() || tradeBrief(id)

/** What the coordinator is told of the experts and how to bring them in. */
function coordinatorBrief(experts: boolean, settings: TeamSettings): string {
  if (!experts) return ''
  const list = expertsIn(settings)
    .map((e) => `- ${e.id}: the ${e.english} (${KNOWS[e.id].split('.')[0].replace(/^You /, '').toLowerCase()}).`)
    .join('\n')
  return `You coordinate a team of experts, each one a trade, whom you bring in with consult_expert:
${list}

${tradeOf('assistant', settings)}
You can also submit_proposal for your own changes and report_missing_feature, as the experts do.`
}

/** What standards a speaker goes by where the drawing stands, in English, as its brief says (shown in the preferences). */
export const standardsOf = (id: SpeakerId, doc: Document, language: string): string => standards(id, countryOf(doc, language))

/** The brief of a speaker, sent at the start of its conversation, after the drawing: its trade, its scope, the rules of where the building is. */
export function briefOf(id: SpeakerId, setting: { doc: Document; language: string; experts: boolean } & TeamSettings): string {
  if (id === 'assistant') return coordinatorBrief(setting.experts, setting)
  const expert = speakerOf(id)
  return `You are the ${expert.english} of the Assistant built into OpenCalque, called in by the Assistant or spoken to directly by the person.

${tradeOf(id, setting)}

${standards(id, countryOf(setting.doc, setting.language))}

${EVERY_EXPERT}`
}

/** What a speaker may change besides the objects of its trade, for the person (the preferences). */
export const ALSO_CHANGES: Partial<Record<SpeakerId, string>> = {
  assistant: msg('Everything of no trade: walls, dimensions, texts, pages, sheets'),
  architect: msg('Walls, floors and rooms'),
  interior: msg('Placed components, the material of walls and floors, the names of rooms'),
  electrician: msg('What controls what, and the circuit each light and appliance is on'),
}

/** What of the drawing's objects each trade can draw, for its brief: the kinds of its trade the app has. */
export function kindsOf(id: ExpertId, registry: Registry): string[] {
  return [...registry.parametric.keys()].filter((kind) => listed(KINDS[id], kind))
}

// ---------------------------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------------------------

/** The colour of a speaker: the person's, else its pastel. */
export const colorOf = (id: SpeakerId, chosen: Record<string, string>): string => chosen[id] ?? speakerOf(id).color

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map(linear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** How far apart two colours read, from 1 (the same) to 21 (black on white). */
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const hex = (rgb: number[]) => `#${rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('')}`

/**
 * The ink of a colour: the same hue darkened (lightened on a dark theme) until it reads at 4.5:1
 * at least on `background`, for text, icons, the outline of the cursor and the lines of a preview.
 */
export function inkOf(color: string, background: string): string {
  const dark = luminance(background) < 0.2
  const rgb = channels(/^#[0-9a-f]{6}$/i.test(color) ? color : '#888888')
  for (let k = 0; k <= 1.0001; k += 0.04) {
    const mixed = rgb.map((c) => (dark ? c + (1 - c) * k : c * (1 - k)))
    if (contrast(hex(mixed), background) >= 4.5) return hex(mixed)
  }
  return dark ? '#ffffff' : '#000000'
}
