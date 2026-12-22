import { describe, expect, it } from 'vitest'
import { drawnBySoftware } from './render'

/** A WebGL context that names its renderer `name`, through the extension that unmasks it or without it. */
const context = (name: string, unmasked = true) =>
  ({
    RENDERER: 0x1f01,
    getExtension: (id: string) => (unmasked && id === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null),
    getParameter: (which: number) => (which === (unmasked ? 0x9246 : 0x1f01) ? name : 'WebKit WebGL'),
  }) as unknown as WebGL2RenderingContext

describe('drawnBySoftware (#128)', () => {
  it('knows the renderers that draw with the processor, which the tests drive', () => {
    expect(drawnBySoftware(context('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'))).toBe(true)
    expect(drawnBySoftware(context('llvmpipe (LLVM 15.0.7, 256 bits)'))).toBe(true)
    expect(drawnBySoftware(context('ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)'))).toBe(true)
    expect(drawnBySoftware(context('SwiftShader', false))).toBe(true)
  })

  it('leaves a graphics card drawing twice as large', () => {
    expect(drawnBySoftware(context('ANGLE (NVIDIA, NVIDIA GeForce GTX 1070 Direct3D11 vs_5_0 ps_5_0, D3D11)'))).toBe(false)
    expect(drawnBySoftware(context('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)'))).toBe(false)
    expect(drawnBySoftware(context('Apple M2'))).toBe(false)
  })
})
