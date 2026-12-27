import type { TradeSheetWords } from '@opencalque/core'
import { language, msg, t } from '../i18n'
import { EXPERTS } from '../ai/experts'
import { allTableLabels } from './tables'

/*
 * The sheet a trade hands its craftsman (`make_trade_sheet`), as the editor words it: in the
 * language in use, as tables are (`newTable`), so that the sheet reads the same wherever the
 * drawing is opened.
 */

/** What each trade's sheet and page are called, by trade id. */
export const TRADE_NAMES: Record<string, string> = {
  electrician: msg('Electrical'),
  lighting: msg('Lighting'),
  heating: msg('Heating'),
  kitchen: msg('Kitchen'),
  plumber: msg('Plumbing'),
  interior: msg('Interior layout'),
  landscape: msg('Garden'),
  architect: msg('Architecture'),
  client: msg('Programme and areas'),
}

/** The words of a trade's sheet in the language in use. */
export function tradeSheetWords(trade: string): TradeSheetWords {
  const name = TRADE_NAMES[trade] ? t(TRADE_NAMES[trade]) : undefined
  return {
    ...(name ? { page: name, sheet: t('{trade} — layout', { trade: name }) } : {}),
    legend: t('Legend'),
    byRoom: t('Quantities by room'),
    controls: t('What controls what'),
    circuits: t('Circuits and power balance'),
    diagram: t('Single-line diagram'),
    rooms: t('Rooms'),
    floors: t('Floor areas by material'),
    walls: t('Walls by material'),
    openings: t('Doors and windows'),
    remarks: t('Mounting heights and remarks'),
    elevation: t('Elevation'),
    plan: t('Plan'),
    mention: t('Indicative plan made with OpenCalque, to be checked by the installer.'),
    labels: allTableLabels(),
    language: language(),
    // The layers each trade's objects go on: those the experts put them on.
    layers: Object.fromEntries(EXPERTS.flatMap((expert) => (expert.layer ? [[expert.id, t(expert.layer)]] : []))),
  }
}
