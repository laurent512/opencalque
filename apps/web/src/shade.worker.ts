import { shadeOf, type ShadeInput, type Vec2 } from '@opencalque/core'

/*
 * Works the sun's shade out away from the thread that draws (`shade.ts`): handed what casts it, as
 * plain numbers (`ShadeInput`), and a way to the sun, it answers with the shade (`shadeOf`), or with
 * `failed` when it could not. It holds the last input it was handed, which comes only when it changed.
 */

const scope = self as unknown as { postMessage(data: unknown): void; onmessage: ((event: MessageEvent) => void) | null }
let held: ShadeInput | null = null

scope.onmessage = (event: MessageEvent<{ input?: ShadeInput; towards: Vec2; altitude: number }>) => {
  const { input, towards, altitude } = event.data
  if (input) held = input
  try {
    if (!held) throw new Error('No input to work the shade out from')
    scope.postMessage({ light: shadeOf(held, towards, altitude) })
  } catch (error) {
    scope.postMessage({ failed: String(error) })
  }
}
