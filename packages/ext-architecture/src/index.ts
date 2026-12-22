import type { Extension, Op, ParametricKind } from '@opencalque/core'
import { bathtub, showerHead, showerTray, toilet, wallHungToilet, washbasin } from './bathroom'
import { column } from './column'
import { slabOpening, wallOpening, wallSlot } from './breakthroughs'
import { compass } from './compass'
import { banquette, chair, cornerSofa, desk, highChair, officeChair, sofa } from './furniture'
import { airConditioner, fireplace, gasBoiler, heatPump, radiator, towelRadiator, waterHeater } from './heating'
import { bedsideTable, chestOfDrawers, sideboard, wardrobe } from './bedroom'
import { baseUnit, freezer, fridge, hood, splashback, tallUnit, tumbleDryer, wallCabinet, washingMachine, worktop } from './kitchen'
import { door, windowKind } from './openings'
import { roof } from './roof'
import { roofOpening, roofWindow } from './roofwindow'
import { boxing, lintel } from './structure'
import { pt } from './shared'
import { lStair, spiralStair, straightStair, uStair } from './stairs'
import { translations } from './translations'
import { KEYWORDS } from './keywords'

/**
 * Bundled extension, and the reference for writing one: it depends only on @opencalque/core and
 * contributes doors, windows, stairs, washbasins, a bathtub, toilets, a shower tray and its
 * fittings, the kitchen (units with a sink, a hob or a dishwasher, worktop, appliances, hood, splashback), bedroom
 * furniture, a corner sofa, a banquette, columns, lintels and boxings, openings and slots through walls, ceilings and floors, heating (a radiator, a towel radiator, an air conditioner's indoor unit, a heat pump's outdoor unit, a gas boiler, a water heater, a fireplace), roofs, roof windows and roof openings, and one command.
 * Furniture and appliances draw themselves in elevations, from in front and from the side
 * (`front`, `side`, in fronts.ts).
 *
 * Every object is drawn in local coordinates with the insertion point at the origin. Doors and
 * windows run along +X (the wall centerline) and are told the thickness of the wall they sit in.
 */
export { boxingAround, type PlacedLintel } from './structure'

export const architecture: Extension = {
  id: 'opencalque.architecture',
  name: 'Architecture',
  version: '0.5.0',
  translations,
  activate(api) {
    // Each object with the other words it is searched by, and so each of its ready configurations.
    const said = (keywords: string | undefined) => (keywords ? { keywords } : {})
    const register = (kind: ParametricKind) =>
      api.registerParametric({ ...kind, ...said(KEYWORDS[kind.kind]), ...(kind.models ? { models: kind.models.map((model) => ({ ...model, ...said(KEYWORDS[model.id]) })) } : {}) })
    for (const kind of [door, windowKind, straightStair, lStair, uStair, spiralStair, lintel, boxing, column]) register(kind)
    // Openings and slots through walls, ceilings and floors, as DIN 1356-1 draws them.
    for (const kind of [slabOpening, wallOpening, wallSlot]) register(kind)
    // How tall each stands on the floor, which an elevation draws them as, and, for those whose back
    // goes against a wall (their own Y = 0), standing against it: they snap to walls and follow them.
    const tall = (kind: ParametricKind, mm: number, against = true): ParametricKind => ({ ...kind, height: () => mm, ...(against ? { mount: { on: 'floor' } } : {}) })
    register(tall(washbasin('arch.washbasin', 'Washbasin', 600, 450, 1), 850))
    register(tall(washbasin('arch.washbasin.double', 'Double washbasin', 1200, 500, 2), 850))
    register(tall(bathtub, 580))
    for (const kind of [toilet, wallHungToilet, showerTray, showerHead]) register(kind)
    register(tall(fridge('arch.fridge', 'Fridge', 600, 650, 1, 1850), 1850))
    register(tall(fridge('arch.fridge.american', 'American fridge', 910, 730, 2, 1780), 1780))
    // Standing against the wall, as tall as their height says: a base unit is a sink, a hob or a dishwasher too (its `models`).
    for (const kind of [baseUnit, worktop, tallUnit, washingMachine, tumbleDryer, freezer, bedsideTable, chestOfDrawers, sideboard, wardrobe]) register(kind)
    // Hung on the wall at its height, not standing on the floor.
    register(wallCabinet)
    register(hood)
    register(splashback)
    // Against two walls, which a snap to one cannot put it against.
    register(tall(cornerSofa, 850, false))
    for (const kind of [sofa('arch.sofa', 'Sofa', 1600, 2), sofa('arch.armchair', 'Armchair', 850, 1), chair, highChair, banquette, desk, officeChair]) register(kind)
    for (const kind of [radiator, towelRadiator, airConditioner, heatPump, gasBoiler, waterHeater, fireplace]) register(kind)
    register(compass)
    // Over the walls, at their top: it stands against none. What goes through it is set in it, by where it is.
    register(roof)
    register(roofWindow)
    register(roofOpening)

    api.registerCommand({
      id: 'arch.room',
      title: 'Insert 4 × 3 m room',
      run(host) {
        const corners = [pt(0, 0), pt(4000, 0), pt(4000, 3000), pt(0, 3000)]
        host.apply(
          corners.map((a, i): Op => ({
            op: 'add_node',
            node: { type: 'wall', parent: host.scope, layer: host.activeLayer, a, b: corners[(i + 1) % 4], thickness: 200 },
          })),
        )
      },
    })
  },
}
