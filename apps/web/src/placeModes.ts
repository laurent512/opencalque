import { msg } from './i18n'
import { setTool, useStore, type Placing } from './store'
import type { Tool } from './tools'

/*
 * The buttons of the toolbar whose objects come in modes, chosen in the bar above the tools as the
 * way dimensions are drawn is (#131, the owner's choice): Window, in a wall or in a roof; Roof, a
 * roof or an opening in one where a storey above goes up through it; Stair, straight, L-shaped,
 * U-shaped or spiral, its main settings under the modes (`StairSettings` in QuickBar.tsx). A mode
 * is an object placed (its kind) or a tool.
 */

export type PlaceMode = { id: string; word: string; tool?: Tool }

export const PLACE_MODES = {
  window: [
    { id: 'arch.window', word: msg('Wall') },
    { id: 'arch.roofwindow', word: msg('Roof') },
  ],
  roof: [
    { id: 'arch.roof', word: msg('Roof') },
    { id: 'roofopening', word: msg('Roof opening'), tool: 'roofopening' },
  ],
  stair: [
    { id: 'arch.stair', word: msg('Straight') },
    { id: 'arch.stair.l', word: msg('L-shaped') },
    { id: 'arch.stair.u', word: msg('U-shaped') },
    { id: 'arch.stair.spiral', word: msg('Spiral') },
  ],
} satisfies Record<string, PlaceMode[]>

export type ModeButton = keyof typeof PLACE_MODES

/** The mode in use, as the store says it: the tool, or the kind of object placed. */
export function placeModeOf(tool: Tool, placing: Placing | null): string | null {
  if (tool === 'roofopening') return 'roofopening'
  return tool === 'place' && placing?.type === 'parametric' ? placing.kind : null
}

/** The button whose mode is in use, if any. */
export const buttonOfMode = (mode: string | null): ModeButton | null => (Object.keys(PLACE_MODES) as ModeButton[]).find((button) => (PLACE_MODES[button] as PlaceMode[]).some((one) => one.id === mode)) ?? null

/** The mode each button was last used in, which it takes up again when pressed. */
const lastMode: Record<ModeButton, string> = { window: PLACE_MODES.window[0].id, roof: PLACE_MODES.roof[0].id, stair: PLACE_MODES.stair[0].id }

/** What a stair placed keeps when its shape is changed in the bar: the way it goes, which all four have. */
const KEPT_ACROSS: Partial<Record<ModeButton, string[]>> = { stair: ['goes'] }

export function pickMode(id: string): void {
  const button = buttonOfMode(id)
  const mode = button && (PLACE_MODES[button] as PlaceMode[]).find((one) => one.id === id)
  if (!button || !mode) return
  lastMode[button] = id
  if (mode.tool) return setTool(mode.tool)
  const now = useStore.getState().placing
  const before = now?.type === 'parametric' && buttonOfMode(now.kind) === button ? (now.props ?? {}) : {}
  const kept = Object.fromEntries((KEPT_ACROSS[button] ?? []).filter((key) => before[key] !== undefined).map((key) => [key, before[key]]))
  setTool('place', { type: 'parametric', kind: id, ...(Object.keys(kept).length > 0 ? { props: kept } : {}) })
}

/** A button of modes pressed: the mode it was last used in, else its first. */
export const pickButton = (button: ModeButton): void => pickMode(lastMode[button])
