import * as THREE from 'three'
import { eyeHeightOf, fovOf, lookOf, pitchOf, seenFrom, solidHeights, type Camera, type Primitive, type Solid, type Vec2 } from '@opencalque/core'

/*
 * What a viewpoint sees, drawn with three.js: the solids of the plan (`massing`) raised and looked
 * at from the eye. Loaded only when the Perspective panel shows, so that the editor does not carry
 * three.js until it is needed.
 *
 * Its lines are found on the picture, not on the solids: a first pass draws which way each surface
 * faces and how far it is, a second draws a line where either changes suddenly. So a wall cut in
 * stretches around a window shows no line where the stretches meet, only its real edges, and the
 * outline of anything against what is behind it.
 *
 * Each object's faces carry what the drawing draws of it (`drawings` on its solid): its plan on its
 * top, its front, side and back on the faces that look that way, so that a sink shows its bowls and
 * tap, a hob its rings, a base unit its doors. They are painted into pictures, kept while they do not
 * change, and drawn in a pass of their own (`inkScene`) that the last pass lays over the view, so
 * that they show in every look but the depth map.
 *
 * The plan's (x, y), and the height h above the floor, are three.js's (x, h, y): Y up.
 *
 * With a sun on the plan it looks at (`cameraSun`), the view is lit by it and its shade is cast by
 * a shadow map: shaded, as light; in lines, as a grey laid over the white (`shadowed`), which a pass
 * of its own draws on the nearest faces only.
 *
 * What gives light (a slab of finish 'light': a lamp's shade, a spot, a strip) glows in every look.
 * In the evening or at night (`setDusk`), the daylight dims and the sun sets, and each lights the
 * view from under it (`lampsOf`), shining down: a spot in its cone, anything else in a wide soft one
 * (a shade, a ceiling light, a strip from points along it: lit all round, a lamp just under the
 * ceiling turned it white), the nearest casting shade; in lines, the light of the shaded picture is
 * laid under them.
 */

/** How the view is drawn: black lines on white, shaded grey with its lines, or how far each point is. */
export type Look = 'lines' | 'clay' | 'depth'

/** The light of the hour the view is drawn in: daylight (and the sun), or dusk or night, the lamps lit. */
export type Dusk = 'day' | 'evening' | 'night'

const COLOURS: Record<Solid['role'] | 'ground', number> = {
  wall: 0xf4f4f2,
  object: 0xd8d2c8,
  glass: 0xb9cfe0,
  ceiling: 0xfafafa,
  shaft: 0xf4f4f2,
  slab: 0xebe9e5,
  ground: 0xe4e2de,
}

/**
 * How the finishes kinds give their slabs look (`KindSolid.finish`): shaded, and in the pass of
 * drawings, which every look but the depth map lays over the view.
 */
const FINISHES: Record<NonNullable<Solid['finish']>, { shaded: number; ink: number }> = {
  plain: { shaded: 0xd8d2c8, ink: 0xffffff },
  dark: { shaded: 0x232323, ink: 0x6a6a6a },
  metal: { shaded: 0xc4c8cc, ink: 0xdedede },
  // What gives light: as bright as anything can be, in a warm tint every look shows.
  light: { shaded: 0xffffff, ink: 0xffe2a0 },
}

/**
 * The lamps: how far apart the points a strip lights from are, the most of them on one strip, the
 * most lamps lit in a view (the nearest the eye), and how many of them cast shade (each a picture
 * of the scene made again when the solids change, and a texture, of which a GPU has sixteen).
 */
const LAMP_SPACING = 350
const MOST_ALONG = 10
const MOST_LAMPS = 24
const SHADED_LAMPS = 8
/** How wide the cone of a lamp that says no beam is, in degrees: all it lights under it. */
const WIDE = 150
/** How far under a slab of light its lamp is, and how far it reaches, in mm. */
const UNDER = 15
const LAMP_REACH = 7000
/** The colour of lamps, about 3000 K, and how strong one is: lighting half as much as the sky by day, 2 m away. */
const LAMP_COLOUR = 0xffd7a6
const LAMP_POWER = 0.8 * 2000 * 2000
/** The sky at each hour: how strong, and its colour over and under. */
const SKIES: Record<Dusk, { intensity: number; sky: number; ground: number }> = {
  day: { intensity: 1.6, sky: 0xffffff, ground: 0xb8b4ac },
  evening: { intensity: 0.45, sky: 0xbfcbe6, ground: 0x8c8478 },
  night: { intensity: 0.12, sky: 0x9aa8cc, ground: 0x5c5650 },
}

/** Where a lamp is, and for a spot how wide its cone is across, in degrees; how strong, as a share of `LAMP_POWER`. */
interface Lamp {
  at: THREE.Vector3
  beam?: number
  power: number
}

/**
 * Where a slab of light lights from: just under it, from its middle, or along it when it is long
 * and narrow (a strip), from points `LAMP_SPACING` apart; a spot in its beam.
 */
function lampsOf(solid: Solid): Lamp[] {
  const ring = solid.outline
  let [p, q, far] = [ring[0], ring[0], 0]
  for (let i = 0; i < ring.length; i++)
    for (let j = i + 1; j < ring.length; j++) {
      const d = Math.hypot(ring[j].x - ring[i].x, ring[j].y - ring[i].y)
      if (d > far) [p, q, far] = [ring[i], ring[j], d]
    }
  const middle = { x: ring.reduce((sum, r) => sum + r.x, 0) / ring.length, y: ring.reduce((sum, r) => sum + r.y, 0) / ring.length }
  const h = solid.bottom - UNDER
  const beam = solid.beam && solid.beam > 0 ? { beam: solid.beam } : {}
  if (far <= 0) return [{ at: new THREE.Vector3(middle.x, h, middle.y), ...beam, power: 1 }]
  const axis = { x: (q.x - p.x) / far, y: (q.y - p.y) / far }
  let [from, to, wide] = [Infinity, -Infinity, 0]
  for (const r of ring) {
    const [dx, dy] = [r.x - middle.x, r.y - middle.y]
    const t = dx * axis.x + dy * axis.y
    ;[from, to, wide] = [Math.min(from, t), Math.max(to, t), Math.max(wide, 2 * Math.abs(dx * axis.y - dy * axis.x))]
  }
  const n = far > 2.5 * wide && far >= 2 * LAMP_SPACING ? Math.min(MOST_ALONG, Math.round(far / LAMP_SPACING)) : 1
  if (n === 1) return [{ at: new THREE.Vector3(middle.x, h, middle.y), ...beam, power: 1 }]
  // A strip gives about as much light for its length as a lamp for every 60 cm of it.
  return Array.from({ length: n }, (_, i) => {
    const t = from + ((to - from) * (i + 0.5)) / n
    return { at: new THREE.Vector3(middle.x + axis.x * t, h, middle.y + axis.y * t), ...beam, power: ((to - from) / n / 600) * 0.6 }
  })
}

/** How near and how far the eye sees, in mm: further, as far as what it is given reaches (`render`). */
/** How long `makePieces` holds the page at most before letting the browser draw, in ms. */
const SLICE = 12

const NEAR = 100
const FAR = 200000
/** How many layers of faces of a level seen through are drawn behind its nearest: its walls, inside and out, and what stands in its rooms. */
const PEELS = 6

const EDGES = /* glsl */ `
  uniform sampler2D normals;
  uniform sampler2D depths;
  uniform sampler2D shaded;
  uniform sampler2D inks;
  uniform vec2 texel;
  // How far apart, in pixels, the points compared to find a line are: how thick the lines are.
  uniform float spread;
  uniform float near;
  uniform float far;
  uniform int look;
  uniform float reach;
  // What is selected, where it is seen (white), and whether anything is; drawn tinted and outlined in the accent colour.
  uniform sampler2D mask;
  uniform bool marked;
  uniform vec3 accent;
  // How strongly what is selected is tinted: 0, only outlined.
  uniform float tint;
  // In lines, a sun's shade, drawn over white into the shaded picture.
  uniform bool shadowed;
  // Drawn over the picture of the solid levels: a level seen through, where its faces are nearest
  // (white in layer, a line's width round them too, so that its outline is drawn), as opaque as fade.
  uniform sampler2D layer;
  uniform bool layered;
  uniform float fade;
  // A layer of faces of a level seen through, behind its nearest (PEELS): its lines alone, as opaque as fade.
  uniform bool lining;
  // What gives light, where it is seen (white), and whether anything does: drawn bright, with no
  // line over it, and a halo round it. A strip only a few pixels wide was all line.
  uniform sampler2D glows;
  uniform bool glowing;
  varying vec2 vUv;

  const vec3 GLOW = vec3(1.0, 0.92, 0.72);
  // How much light is round a point: the glow averaged over squares 8 and 32 pixels across (the
  // picture's smaller copies), each made up for how thin what glows is in it. Sampled at points
  // round it instead, a thin strip showed as copies of itself.
  float halo() {
    float near = texture2D(glows, vUv, 3.0).r;
    float far = texture2D(glows, vUv, 5.0).r;
    return clamp(near * 2.5 + far * 5.0, 0.0, 1.0);
  }

  // 1/z is what is linear across a flat surface on the picture: its second difference is 0 there.
  float inverseZ(vec2 uv) {
    float d = texture2D(depths, uv).x;
    if (d >= 1.0) return 0.0;
    float z = near * far / (far - d * (far - near));
    return 1.0 / z;
  }
  vec3 normalAt(vec2 uv) { return texture2D(normals, uv).xyz * 2.0 - 1.0; }

  // The colour of a point, with what is selected tinted, and outlined where it meets anything else.
  vec4 chosen(vec3 colour) {
    if (!marked) return vec4(colour, 1.0);
    float m = texture2D(mask, vUv).r;
    vec2 ox = vec2(texel.x * (spread + 1.0), 0.0);
    vec2 oy = vec2(0.0, texel.y * (spread + 1.0));
    float around = texture2D(mask, vUv - ox).r + texture2D(mask, vUv + ox).r + texture2D(mask, vUv - oy).r + texture2D(mask, vUv + oy).r;
    float rim = m > 0.5 ? step(around, 3.5) : step(0.5, around);
    vec3 tinted = mix(colour, accent, tint * m);
    return vec4(mix(tinted, accent, rim), 1.0);
  }

  vec4 seenThrough(vec4 colour) {
    if (!layered) return colour;
    vec2 ox = vec2(texel.x * spread, 0.0);
    vec2 oy = vec2(0.0, texel.y * spread);
    float m = max(texture2D(layer, vUv).r, max(max(texture2D(layer, vUv - ox).r, texture2D(layer, vUv + ox).r), max(texture2D(layer, vUv - oy).r, texture2D(layer, vUv + oy).r)));
    return vec4(colour.rgb, m * fade);
  }

  void main() {
    float c = inverseZ(vUv);
    if (look == 2) {
      // A depth map: near is white, as depth models expect.
      float z = c > 0.0 ? 1.0 / c : far;
      float v = 1.0 - clamp(z / reach, 0.0, 1.0);
      gl_FragColor = seenThrough(chosen(vec3(v)));
      return;
    }
    vec2 dx = vec2(texel.x * spread, 0.0);
    vec2 dy = vec2(0.0, texel.y * spread);
    float l = inverseZ(vUv - dx), r = inverseZ(vUv + dx), u = inverseZ(vUv + dy), b = inverseZ(vUv - dy);
    float scale = max(max(c, max(l, r)), max(u, b));
    float jump = scale > 0.0 ? max(abs(l + r - 2.0 * c), abs(u + b - 2.0 * c)) / scale : 0.0;
    vec3 n = normalAt(vUv);
    float turn = 0.0;
    if (c > 0.0) {
      turn = max(turn, l > 0.0 ? 1.0 - dot(n, normalAt(vUv - dx)) : 1.0);
      turn = max(turn, r > 0.0 ? 1.0 - dot(n, normalAt(vUv + dx)) : 1.0);
      turn = max(turn, u > 0.0 ? 1.0 - dot(n, normalAt(vUv + dy)) : 1.0);
      turn = max(turn, b > 0.0 ? 1.0 - dot(n, normalAt(vUv - dy)) : 1.0);
    } else {
      turn = (l > 0.0 || r > 0.0 || u > 0.0 || b > 0.0) ? 1.0 : 0.0;
    }
    // A step of 1% in how far things are is a line: the glass of a window 10 cm behind the face of
    // a wall seen from 5 m. Flat surfaces have none, however steeply they are seen.
    float edge = max(smoothstep(0.004, 0.012, jump), smoothstep(0.08, 0.2, turn));
    if (lining) {
      gl_FragColor = vec4(look == 1 ? vec3(0.25) : vec3(0.0), edge * fade);
      return;
    }
    // What the objects' own drawings put on their faces, over white or the shaded picture; both
    // are in linear light, made sRGB here as the screen shows it.
    vec3 light = look == 1 || shadowed ? texture2D(shaded, vUv).rgb : vec3(1.0);
    vec3 base = pow(light * texture2D(inks, vUv).rgb, vec3(1.0 / 2.2));
    vec3 ink = look == 1 ? vec3(0.25) : vec3(0.0);
    if (!glowing) {
      gl_FragColor = seenThrough(chosen(mix(base, ink, edge)));
      return;
    }
    // On what glows and just round it, no line: its outline would hide it.
    vec2 ox = vec2(texel.x * (spread + 1.0), 0.0);
    vec2 oy = vec2(0.0, texel.y * (spread + 1.0));
    float g = texture2D(glows, vUv).r;
    float near = max(g, max(max(texture2D(glows, vUv - ox).r, texture2D(glows, vUv + ox).r), max(texture2D(glows, vUv - oy).r, texture2D(glows, vUv + oy).r)));
    vec3 colour = mix(base, ink, edge * (1.0 - near));
    gl_FragColor = seenThrough(chosen(mix(colour, GLOW, max(near, halo() * 0.6))));
  }
`

/**
 * A layer of the faces of a level seen through: those past the layer drawn before (`before`, its
 * depth), and short of the solid levels (`solid`), which hide it; which way they face, as the first
 * pass draws it, so that their lines are found the same way.
 */
const PEEL_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  void main() {
    vNormal = normalMatrix * normal;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const PEEL = /* glsl */ `
  uniform sampler2D before;
  uniform sampler2D solid;
  uniform vec2 texel;
  uniform float near;
  uniform float far;
  varying vec3 vNormal;
  float distanceOf(float d) { return near * far / (far - d * (far - near)); }
  void main() {
    vec2 uv = gl_FragCoord.xy * texel;
    float z = distanceOf(gl_FragCoord.z);
    // Past the face drawn before by more than the depth can tell apart: not that face again.
    if (z <= distanceOf(texture2D(before, uv).x) + 5.0 + z * 0.0002) discard;
    float s = texture2D(solid, uv).x;
    if (s < 1.0 && z >= distanceOf(s)) discard;
    vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
  }
`

const QUAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

/** The faces a drawing goes on; a face of none is plain (material 0), the others follow in this order. */
type Slot = 'top' | 'front' | 'side' | 'back'
const SLOTS: Slot[] = ['top', 'front', 'side', 'back']

/** A drawing painted as a picture, and the rectangle of the drawing's coordinates it covers. */
interface Painted {
  texture: THREE.CanvasTexture
  rect: { x: number; y: number; w: number; h: number }
  /** What the pass of drawings lays it with, made once. */
  ink: THREE.MeshBasicMaterial
}

/** One solid as drawn: its geometry in the three scenes, kept while the plan holds it unchanged. */
interface Piece {
  geometry: THREE.BufferGeometry
  /** Its material in the shaded pass, and in the pass of drawings, for each of its groups. */
  shaded: THREE.Material
  inks: THREE.Material[]
  /** The drawings painted on it, which are kept while it is. */
  drawings: string[]
  /** The node of the plan it is of: what selecting that node lights in the view. */
  node: string
  /** Kept made but not drawn: its level left out (`setSolids`'s `hidden`). */
  hidden: boolean
  /** How opaque its level is shown, 1 solid (`setSolids`'s `fades`). */
  fade: number
}

/** A mesh of the view, with the geometry it is the only one to draw: what `drop` takes out and frees. */
interface Drawn {
  geometry: THREE.BufferGeometry
  meshes: { scene: THREE.Scene; mesh: THREE.Mesh }[]
}

/**
 * A picture laid flat, facing up, `height` mm above the floor, over `rect` of the plan: a level's
 * plan a 3D view lays flat on its floor (`plans`, `floorSheets`). `node` is what lighting it takes.
 */
export interface Sheet {
  node: string
  picture: HTMLCanvasElement
  rect: { x: number; y: number; w: number; h: number }
  /** What of `rect` it covers, on the plan: the floor of its level (`floorOutlines`). All of it when not given. */
  shapes?: Vec2[][]
  /** The holes in each of `shapes`, by its index: the floor openings of its level, where there is no floor to lay it on. */
  holes?: Vec2[][][]
  height: number
}

/** A sheet's `shapes` laid flat, facing up, at `height`, each point taking the picture where it is in `rect`; each triangle with its own corners, as `merged` takes them to light it. */
function sheetGeometry(shapes: Vec2[][], rect: Sheet['rect'], height: number, holes: Vec2[][][] = []): THREE.BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  for (const [index, shape] of shapes.entries()) {
    if (shape.length < 3) continue
    const cut = (holes[index] ?? []).filter((hole) => hole.length >= 3)
    const triangles = THREE.ShapeUtils.triangulateShape(
      shape.map((p) => new THREE.Vector2(p.x, p.y)),
      cut.map((hole) => hole.map((p) => new THREE.Vector2(p.x, p.y))),
    )
    // The corners are numbered through the outline, then through each hole.
    const points = [...shape, ...cut.flat()]
    for (const corners of triangles) {
      const [a, b, c] = corners.map((i) => points[i])
      // Facing up: three.js takes as the front the side its points go round anticlockwise, seen from above.
      const up = (b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y) > 0
      for (const p of up ? [a, b, c] : [a, c, b]) {
        positions.push(p.x, height, p.y)
        // The picture's first row (v = 1) towards the plan's smaller Y.
        uvs.push((p.x - rect.x) / rect.w, 1 - (p.y - rect.y) / rect.h)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  return geometry
}

/**
 * Stretches of geometries made one: their faces one after the other, for one draw of them all. A
 * plan of a few rooms is thousands of slabs, which drawn one by one, three times over, made each
 * step of a drag wait on as many draws.
 */
function merged(parts: { geometry: THREE.BufferGeometry; start: number; count: number }[]): THREE.BufferGeometry {
  const total = parts.reduce((n, part) => n + part.count, 0)
  const sizes = { position: 3, normal: 3, uv: 2 } as const
  const geometry = new THREE.BufferGeometry()
  for (const [name, size] of Object.entries(sizes)) {
    const out = new Float32Array(total * size)
    let at = 0
    for (const { geometry: from, start, count } of parts) {
      const array = from.getAttribute(name).array as Float32Array
      out.set(array.subarray(start * size, (start + count) * size), at)
      at += count * size
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(out, size))
  }
  return geometry
}

/**
 * Pixels of a painted drawing to a millimetre, and the most it has on a side. At 2048, the floor of
 * each room was a picture of 3 or 4 million pixels: 163 million for a plan of 30 flats, which the
 * graphics card took 2 s to receive (6 s for 90 flats), the screen still meanwhile. At 1024 a line
 * stays 2 pixels wide or more (`INK_SHARE`).
 */
const DENSITY = 1
const LARGEST = 1024
/** How many pixels of painted drawings are sent to the graphics card in a frame, behind the loader (`upload`). */
const SENT_A_FRAME = 4_000_000
/** How thick a line of a drawing is painted, in mm for each pixel of its weight on the plan. */
const INK_MM = 3
/**
 * And this share of the drawing's larger side, up to `INK_MOST`, so that what is far, or small in
 * the picture, keeps lines that can be seen. The same on whatever is 60 cm or more on its larger
 * side: the lines of a unit and of the one beside it or behind it, of another width, depth or height
 * (a unit made shallower, a tall unit up to the ceiling), are as thick where they meet. Taken from
 * the smaller side, a unit made 34 cm deep had a worktop's underside half as thick as the next one's.
 */
const INK_SHARE = 1 / 60
const INK_MOST = 10
const INK = '#262626'

/** Paints a drawing as a picture, white round it so that what of a face lies outside it stays plain. */
function paintDrawing(prims: Primitive[]): Omit<Painted, 'ink'> | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  const take = (x: number, y: number) => {
    ;[x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
  }
  for (const p of prims) {
    if (p.kind === 'path') for (const q of p.points) take(q.x, q.y)
    else if (p.kind === 'ellipse') {
      const r = Math.max(Math.abs(p.rx), Math.abs(p.ry))
      take(p.cx - r, p.cy - r)
      take(p.cx + r, p.cy + r)
    }
  }
  if (!Number.isFinite(x0) || Math.max(x1 - x0, y1 - y0) < 1) return null
  const pad = Math.max(10, 0.05 * Math.max(x1 - x0, y1 - y0))
  const ink = Math.min(INK_MOST, Math.max(INK_MM, INK_SHARE * Math.max(x1 - x0, y1 - y0)))
  const rect = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad }
  const scale = Math.min(DENSITY, LARGEST / Math.max(rect.w, rect.h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(2, Math.ceil(rect.w * scale))
  canvas.height = Math.max(2, Math.ceil(rect.h * scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const p of prims) {
    ctx.beginPath()
    if (p.kind === 'path') {
      if (p.points.length === 0) continue
      ctx.moveTo(p.points[0].x, p.points[0].y)
      for (const q of p.points.slice(1)) ctx.lineTo(q.x, q.y)
      if (p.closed) ctx.closePath()
    } else if (p.kind === 'ellipse') {
      ctx.ellipse(p.cx, p.cy, Math.abs(p.rx), Math.abs(p.ry), ((p.rotation ?? 0) * Math.PI) / 180, 0, 2 * Math.PI)
    } else continue
    const closed = p.kind === 'ellipse' || p.closed
    // A fill of the stroke's colour is ink; any other hides what is under it, as on paper, in its own colour.
    if (closed && p.fill && p.fill !== 'none') {
      ctx.fillStyle = '#ffffff'
      ctx.fillStyle = p.fill === 'stroke' ? INK : p.fill.startsWith('var(') ? '#ffffff' : p.fill
      ctx.fill()
    }
    if (p.stroke !== 'none') {
      ctx.lineWidth = Math.max(0.6, p.strokeWidth ?? 1) * ink
      ctx.setLineDash(p.dash ? p.dash.map((d) => d * ink) : [])
      ctx.strokeStyle = INK
      ctx.stroke()
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping
  return { texture, rect }
}

/** Twice the area inside a ring of points: positive one way round, negative the other. */
function turning(ring: Vec2[]): number {
  let area = 0
  for (let i = 0; i < ring.length; i++) area += ring[i].x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * ring[i].y
  return area
}

/**
 * A solid raised from its outline on the plan, in three.js's axes, face by face: its top, its
 * bottom and its sides, each in the group of the material of the drawing it takes (0 for none).
 */
/** The ground: a square `span` wide round (cx, cy) on the plan, just under the floor at `at`, facing up, with `holes` cut out of it. */
function groundGeometry(cx: number, cy: number, span: number, holes: Vec2[][], at = 0): THREE.BufferGeometry {
  const half = span / 2
  const square = [
    { x: cx - half, y: cy - half },
    { x: cx + half, y: cy - half },
    { x: cx + half, y: cy + half },
    { x: cx - half, y: cy + half },
  ]
  const cut = holes.filter((hole) => hole.length >= 3)
  const all = [square, ...cut].flat()
  const triangles = THREE.ShapeUtils.triangulateShape(
    square.map((p) => new THREE.Vector2(p.x, p.y)),
    cut.map((hole) => hole.map((p) => new THREE.Vector2(p.x, p.y))),
  )
  const positions: number[] = []
  for (const corners of triangles) {
    const [a, b, c] = corners.map((i) => new THREE.Vector3(all[i].x, at - 1, all[i].y))
    // Facing up: three.js takes as the front the side its points go round anticlockwise.
    const up = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).y > 0
    for (const p of up ? [a, b, c] : [a, c, b]) positions.push(p.x, p.y, p.z)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  return geometry
}

function solidGeometry(solid: Solid, painted: Partial<Record<Slot, Painted>>): THREE.BufferGeometry | null {
  if (solid.outline.length < 3 || !(solid.top - solid.bottom > 0)) return null
  const bySlot: { positions: number[]; normals: number[]; uvs: number[] }[] = SLOTS.concat(['top']).map(() => ({ positions: [], normals: [], uvs: [] }))
  const at = (p: Vec2, h: number) => new THREE.Vector3(p.x, h, p.y)
  /** A triangle, turned to face `normal`: three.js draws as its front the side its points go round anticlockwise. */
  const triangle = (points: THREE.Vector3[], uv: [number, number][], normal: THREE.Vector3, slot: number) => {
    const facing = new THREE.Vector3().subVectors(points[1], points[0]).cross(new THREE.Vector3().subVectors(points[2], points[0])).dot(normal)
    const into = bySlot[slot]
    for (const i of facing < 0 ? [0, 2, 1] : [0, 1, 2]) {
      into.positions.push(points[i].x, points[i].y, points[i].z)
      into.normals.push(normal.x, normal.y, normal.z)
      into.uvs.push(uv[i][0], uv[i][1])
    }
  }
  const uvOf = (slot: Slot, x: number, y: number): [number, number] => {
    const rect = painted[slot]!.rect
    return [(x - rect.x) / rect.w, 1 - (y - rect.y) / rect.h]
  }
  const none = (): [number, number] => [0, 0]

  // Its top and its bottom: of a slab that narrows as it goes up, its top is its upper outline, point for point;
  // of one that slopes (a roof, a wall under it), each point as high as it says (`solidHeights`).
  const { bottoms, tops } = solidHeights(solid)
  const rings: { ring: Vec2[]; from: number }[] = []
  let from = 0
  for (const [index, ring] of [solid.outline, ...(solid.holes ?? [])].entries()) {
    if (index === 0 || ring.length >= 3) rings.push({ ring, from })
    from += ring.length
  }
  const holes = rings.slice(1).map(({ ring }) => ring)
  const lows = rings.flatMap(({ ring, from }) => bottoms.slice(from, from + ring.length))
  const highs = rings.flatMap(({ ring, from }) => tops.slice(from, from + ring.length))
  const sloped = !!(solid.bottoms || solid.tops)
  const upper = !holes.length && solid.upper?.length === solid.outline.length ? solid.upper : null
  const all = [solid.outline, ...holes].flat()
  const raised = upper ?? all
  const caps = THREE.ShapeUtils.triangulateShape(
    solid.outline.map((p) => new THREE.Vector2(p.x, p.y)),
    holes.map((hole) => hole.map((p) => new THREE.Vector2(p.x, p.y))),
  )
  const up = new THREE.Vector3(0, 1, 0)
  const down = new THREE.Vector3(0, -1, 0)
  /** The way a sloping triangle faces, up or down as `way` is. */
  const facing = (points: THREE.Vector3[], way: THREE.Vector3) => {
    const n = new THREE.Vector3().subVectors(points[1], points[0]).cross(new THREE.Vector3().subVectors(points[2], points[0]))
    return n.lengthSq() > 1e-12 ? n.normalize().multiplyScalar(n.dot(way) < 0 ? -1 : 1) : way
  }
  const top = painted.top ? SLOTS.indexOf('top') + 1 : 0
  for (const corner of caps) {
    const ring = corner.map((k) => all[k])
    const over = corner.map((k) => raised[k])
    const high = over.map((p, k) => at(p, highs[corner[k]]))
    const low = ring.map((p, k) => at(p, lows[corner[k]]))
    triangle(high, over.map((p) => (top ? uvOf('top', p.x, p.y) : none())), sloped ? facing(high, up) : up, top)
    triangle(low, ring.map(none), sloped ? facing(low, down) : down, 0)
  }

  // Its sides, each taking the drawing of the way it looks.
  const drawings = solid.drawings
  let first = 0
  for (const [index, ring] of [solid.outline, ...holes].entries()) {
    // Out of the solid: away from the inside of its outline, into a hole.
    const out = (turning(ring) > 0 ? 1 : -1) * (index === 0 ? 1 : -1)
    const over = index === 0 && upper ? upper : ring
    const [ringLows, ringHighs] = [lows.slice(first, first + ring.length), highs.slice(first, first + ring.length)]
    first += ring.length
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length
      const [p, q] = [ring[i], ring[j]]
      const length = Math.hypot(q.x - p.x, q.y - p.y)
      if (length < 1e-6) continue
      // Where it slopes, a side may come to nothing (a roof's edge where its underside meets its top).
      if (sloped && ringHighs[i] - ringLows[i] < 1e-6 && ringHighs[j] - ringLows[j] < 1e-6) continue
      const n = { x: ((q.y - p.y) / length) * out, y: (-(q.x - p.x) / length) * out }
      const corners: [Vec2, number][] = [
        [p, ringLows[i]],
        [q, ringLows[j]],
        [over[j], ringHighs[j]],
        [over[i], ringHighs[i]],
      ]
      // A side that leans: the way it faces, out of the solid, from three of its corners.
      let normal = new THREE.Vector3(n.x, 0, n.y)
      if (over !== ring) {
        const [c0, c1, c3] = [at(...corners[0]), at(...corners[1]), at(...corners[3])]
        const leaning = new THREE.Vector3().subVectors(c1, c0).cross(new THREE.Vector3().subVectors(c3, c0))
        if (leaning.lengthSq() > 1e-12) normal = leaning.normalize().multiplyScalar(leaning.dot(normal) < 0 ? -1 : 1)
      }
      let slot = 0
      let uv: [number, number][] = corners.map(none)
      if (drawings) {
        const seen = seenFrom(drawings.facing, n)
        if (painted[seen]) {
          slot = SLOTS.indexOf(seen) + 1
          const { along, facing, origin, base } = drawings
          const k = along.x * along.x + along.y * along.y || 1
          uv = corners.map(([r, h]) => {
            const d = { x: r.x - origin.x, y: r.y - origin.y }
            const x = seen === 'side' ? d.x * facing.x + d.y * facing.y : (d.x * along.x + d.y * along.y) / k
            return uvOf(seen, x, base - h)
          })
        }
      }
      const points = corners.map(([r, h]) => at(r, h))
      triangle([points[0], points[1], points[2]], [uv[0], uv[1], uv[2]], normal, slot)
      triangle([points[0], points[2], points[3]], [uv[0], uv[2], uv[3]], normal, slot)
    }
  }

  // One after the other by material, as three.js draws groups.
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(bySlot.flatMap((s) => s.positions), 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(bySlot.flatMap((s) => s.normals), 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(bySlot.flatMap((s) => s.uvs), 2))
  let start = 0
  for (const [slot, { positions }] of bySlot.entries()) {
    const count = positions.length / 3
    if (count > 0) geometry.addGroup(start, count, slot)
    start += count
  }
  return geometry
}

/**
 * Whether the browser draws WebGL with the processor rather than a graphics card (SwiftShader,
 * llvmpipe, Windows' basic driver): a computer without one, a virtual machine, a remote desktop, the
 * browsers the tests drive. Each pixel then costs as much as a whole picture does on a card: the
 * views are drawn as large as shown, never twice as large.
 */
export function drawnBySoftware(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '')
  return /swiftshader|llvmpipe|softpipe|basic render|software/i.test(name)
}

/** A view of solids from a viewpoint, kept to be drawn again as the plan changes; `dispose` frees what it holds. */
export class PerspectiveView {
  private renderer: THREE.WebGLRenderer
  /** Drawn without a graphics card (`drawnBySoftware`). */
  readonly software: boolean
  private scene = new THREE.Scene()
  private shadedScene = new THREE.Scene()
  /** The drawings on the objects' faces, ink on white, everything else white. */
  private inkScene = new THREE.Scene()
  private eye = new THREE.PerspectiveCamera(60, 16 / 9, NEAR, FAR)
  private target: THREE.WebGLRenderTarget
  private shadedTarget: THREE.WebGLRenderTarget
  private inkTarget: THREE.WebGLRenderTarget
  private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private quadScene = new THREE.Scene()
  private quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private normalMaterial = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide })
  private white = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  /** The corners of the solids on the plan: how far the view reaches decides the shades of a depth map. */
  private corners: Vec2[] = []
  /** The drawings painted, by what they draw, kept while some object in view draws them. */
  private painted = new Map<string, Painted | null>()
  /** The pictures already sent to the graphics card (`upload`). */
  private sent = new WeakSet<THREE.Texture>()
  /**
   * The solids drawn, by what they are: a change of the plan makes again only those it changed, so
   * that the view keeps up with an edit of a large plan.
   */
  private pieces = new Map<string, Piece>()
  /** The ground under them, made again with them. */
  private ground: Drawn | null = null
  /** The meshes the pieces are drawn with, a few for all of them (`batch`). */
  private batches: Drawn[] = []
  /** How opaque each level seen through is shown, the most opaque first: each drawn over the solid ones (`render`). */
  private layers: number[] = []
  /** Where the faces of the level seen through being drawn are nearest, white over black. */
  private layerTarget: THREE.WebGLRenderTarget
  /**
   * A level seen through is an X-ray: behind its nearest faces, each layer of them in turn (`PEELS`),
   * drawn into one of two pictures from the depth of the other, its lines laid over the view; and
   * how far the solid levels are, which hide them.
   */
  private peels: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]
  private solidTarget: THREE.WebGLRenderTarget
  private peelMaterial: THREE.ShaderMaterial
  /** The nodes selected, lit in the view, and the mesh of their pieces drawn into the mask (`maskScene`). */
  private selected = new Set<string>()
  private chosen: Drawn | null = null
  /** The sheets laid in the view (`setSheets`), each with the picture it shows. */
  private sheets: { node: string; drawn: Drawn; texture: THREE.CanvasTexture; ink: THREE.Material; corners: Vec2[]; height: number }[] = []
  private maskScene = new THREE.Scene()
  private maskTarget: THREE.WebGLRenderTarget
  /** What gives light, drawn white over the view in black where it is seen (`glows` in the last pass); empty when nothing does. */
  private glowScene = new THREE.Scene()
  private glowTarget: THREE.WebGLRenderTarget
  private black = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide })
  // Drawn over the same faces as the black: it wins where they are as near (`LessEqualDepth`), and a little nearer still.
  private whiteOver = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthFunc: THREE.LessEqualDepth, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
  /** The materials of the shaded pass and of the finishes, one for each colour, shared by every solid. */
  private materials = new Map<string, THREE.Material>()
  /** What a drawing of an object is, as text, while the same drawing is looked at: an object of several slabs shares its own. */
  private drawingKeys = new WeakMap<Primitive[], string>()
  /** What a solid is, as text, while the same solid is looked at: the plan raised again keeps those of objects it did not change. */
  private solidKeys = new WeakMap<Solid, string>()
  /** The light of the sky, and of the sun: a soft light of its own with no sun on the plan, else that sun, casting shade. */
  private sky = new THREE.HemisphereLight(0xffffff, 0xb8b4ac, 1.6)
  private sunLight = new THREE.DirectionalLight(0xffffff, 1.4)
  private sun: { towards: Vec2; altitude: number } | null = null
  /** The hour the view is drawn in (`setDusk`), the lamps of the slabs of light, and those lighting it now, nearest the eye. */
  private dusk: Dusk = 'day'
  private lamps: Lamp[] = []
  private spots: THREE.SpotLight[] = []
  private lampsPlaced = ''
  /** The box round the solids, from the ground up to how high they go: what the sun's shade is worked out over. */
  private box = { minX: -5000, minY: -5000, maxX: 5000, maxY: 5000, bottom: 0, top: 3000 }
  /** In lines, the depth of the nearest faces first, then the shade where they are in it, over white. */
  private depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })
  private shadeOnly = new THREE.ShadowMaterial({ opacity: 0.18, side: THREE.DoubleSide, depthWrite: false, depthFunc: THREE.LessEqualDepth })

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true })
    this.software = drawnBySoftware(this.renderer.getContext())
    this.renderer.setClearColor(0xffffff, 1)
    const depthTexture = new THREE.DepthTexture(1, 1)
    depthTexture.type = THREE.UnsignedIntType
    this.target = new THREE.WebGLRenderTarget(1, 1, { depthTexture, depthBuffer: true })
    this.shadedTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true, samples: 4 })
    this.inkTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true, samples: 4 })
    this.maskTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true })
    this.layerTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true })
    const depthTarget = () => {
      const depth = new THREE.DepthTexture(1, 1)
      depth.type = THREE.UnsignedIntType
      return new THREE.WebGLRenderTarget(1, 1, { depthTexture: depth, depthBuffer: true })
    }
    this.peels = [depthTarget(), depthTarget()]
    this.solidTarget = depthTarget()
    this.peelMaterial = new THREE.ShaderMaterial({
      vertexShader: PEEL_VERTEX,
      fragmentShader: PEEL,
      side: THREE.DoubleSide,
      uniforms: { before: { value: null }, solid: { value: this.solidTarget.depthTexture }, texel: { value: new THREE.Vector2(1, 1) }, near: { value: NEAR }, far: { value: FAR } },
    })
    // With its smaller copies, made after each drawing, which the halo is read from.
    this.glowTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter })
    const material = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERTEX,
      fragmentShader: EDGES,
      uniforms: {
        normals: { value: this.target.texture },
        depths: { value: depthTexture },
        shaded: { value: this.shadedTarget.texture },
        inks: { value: this.inkTarget.texture },
        texel: { value: new THREE.Vector2(1, 1) },
        spread: { value: 1 },
        near: { value: NEAR },
        far: { value: FAR },
        look: { value: 0 },
        reach: { value: 10000 },
        mask: { value: this.maskTarget.texture },
        marked: { value: false },
        tint: { value: 0.28 },
        shadowed: { value: false },
        layer: { value: this.layerTarget.texture },
        layered: { value: false },
        fade: { value: 1 },
        lining: { value: false },
        glows: { value: this.glowTarget.texture },
        glowing: { value: false },
        // As the page gives it: the last pass writes its colours as they are, with no conversion from linear light.
        accent: { value: new THREE.Color().setStyle('#2f80ed', THREE.LinearSRGBColorSpace) },
      },
      depthTest: false,
      depthWrite: false,
      // Blended over what is drawn already: only a level seen through is drawn less than opaque.
      transparent: true,
    })
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
    this.quadScene.add(this.quad)
    this.shadedScene.add(this.sky)
    this.sunLight.position.set(0.4, 1, 0.25)
    this.shadedScene.add(this.sunLight, this.sunLight.target)
    this.shadedScene.background = new THREE.Color(0xffffff)
    // Its shade made again only when the sun or the solids change, not as the view turns.
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.shadowMap.autoUpdate = false
    this.sunLight.shadow.mapSize.set(2048, 2048)
    this.sunLight.shadow.bias = -0.0004
    this.sunLight.shadow.normalBias = 12
  }

  /**
   * The sun the view is lit by, coming from `towards` on the plan at `altitude` degrees; null for none,
   * the soft light of its own. Down, it lights nothing and the sky is dim.
   */
  setSun(sun: { towards: Vec2; altitude: number } | null): void {
    const same = sun === this.sun || (sun && this.sun && sun.altitude === this.sun.altitude && sun.towards.x === this.sun.towards.x && sun.towards.y === this.sun.towards.y)
    if (same) return
    this.sun = sun
    this.placeSun()
  }

  /** The sun placed, and its shade's box fitted round the solids and the shade they cast. */
  private placeSun(): void {
    const light = this.sunLight
    const sun = this.sun
    const sky = SKIES[this.dusk]
    this.sky.color.setHex(sky.sky)
    this.sky.groundColor.setHex(sky.ground)
    // In the evening and at night, the lamps light the view; no sun, a dim sky.
    if (this.dusk !== 'day') {
      light.castShadow = false
      light.intensity = 0
      this.sky.intensity = sky.intensity
      return
    }
    if (!sun || sun.altitude <= 0) {
      light.castShadow = false
      light.position.set(0.4, 1, 0.25)
      light.target.position.set(0, 0, 0)
      light.intensity = sun ? 0 : 1.4
      this.sky.intensity = sun ? 0.9 : 1.6
      return
    }
    const { minX, minY, maxX, maxY, bottom, top } = this.box
    const centre = new THREE.Vector3((minX + maxX) / 2, (bottom + top) / 2, (minY + maxY) / 2)
    const altitude = (Math.max(sun.altitude, 2) * Math.PI) / 180
    const way = new THREE.Vector3(sun.towards.x * Math.cos(altitude), Math.sin(altitude), sun.towards.y * Math.cos(altitude)).normalize()
    // Round all of it, and as far again as its shade reaches on the ground, up to 30 m.
    const radius = Math.hypot(maxX - minX, maxY - minY, top - bottom) / 2 + Math.min(30000, (top - bottom) / Math.tan(Math.max(altitude, (10 * Math.PI) / 180)))
    light.position.copy(centre).addScaledVector(way, radius * 2)
    light.target.position.copy(centre)
    light.target.updateMatrixWorld()
    const camera = light.shadow.camera
    ;[camera.left, camera.right, camera.top, camera.bottom] = [-radius, radius, radius, -radius]
    ;[camera.near, camera.far] = [Math.max(1, radius * 2 - radius * 1.5), radius * 2 + radius * 1.5]
    camera.updateProjectionMatrix()
    light.castShadow = true
    // Shade as light as a view with no sun is all over; what the sun reaches, lighter.
    light.intensity = 1.8
    this.sky.intensity = 1.6
    this.renderer.shadowMap.needsUpdate = true
  }

  /** The hour the view is drawn in: by day, lit by the sky and the sun; in the evening or at night, by its lamps. */
  setDusk(dusk: Dusk): void {
    if (dusk === this.dusk) return
    this.dusk = dusk
    this.placeSun()
    this.placeLamps(null)
  }

  /**
   * The lamps lighting the view: none by day; else the nearest the eye at `eye` (on the plan and in
   * height), as many as `MOST_LAMPS`, the nearest of them casting shade. Lights are only made or let
   * go when how many there are changes, since three.js makes its shaders again then; moved, their
   * shade is made again.
   */
  private placeLamps(eye: THREE.Vector3 | null): void {
    const lit = this.dusk === 'day' ? [] : [...this.lamps]
    if (eye) lit.sort((a, b) => a.at.distanceToSquared(eye) - b.at.distanceToSquared(eye))
    const chosen = lit.slice(0, MOST_LAMPS)
    const strength = this.dusk === 'night' ? 1 : 0.8
    while (this.spots.length > chosen.length) {
      const light = this.spots.pop()!
      this.shadedScene.remove(light, light.target)
      light.dispose()
    }
    while (this.spots.length < chosen.length) {
      const light = new THREE.SpotLight(LAMP_COLOUR, 0, LAMP_REACH, Math.PI / 6, 0.5, 2)
      light.shadow.mapSize.set(1024, 1024)
      light.shadow.camera.near = 10
      light.shadow.camera.far = LAMP_REACH
      light.shadow.bias = -0.0005
      light.shadow.normalBias = 6
      this.spots.push(light)
      this.shadedScene.add(light, light.target)
    }
    const placed: string[] = []
    chosen.forEach((lamp, i) => {
      const light = this.spots[i]
      light.position.copy(lamp.at)
      light.target.position.set(lamp.at.x, lamp.at.y - 1000, lamp.at.z)
      light.target.updateMatrixWorld()
      // Its cone; a spot's light gathered in it, brighter where it falls, a lamp's spread soft round it.
      const beam = Math.min(WIDE, lamp.beam ?? WIDE)
      light.angle = (beam * Math.PI) / 360
      light.penumbra = lamp.beam ? 0.35 : 1
      light.intensity = LAMP_POWER * lamp.power * strength * (lamp.beam ? 2.5 : 1)
      light.castShadow = i < SHADED_LAMPS
      placed.push(`${lamp.at.x},${lamp.at.y},${lamp.at.z},${beam}`)
    })
    const key = placed.join(';')
    if (key !== this.lampsPlaced) {
      this.lampsPlaced = key
      this.renderer.shadowMap.needsUpdate = true
    }
  }

  /** What a drawing draws, as text: the key of what is painted of it. */
  private keyOf(prims: Primitive[]): string {
    let key = this.drawingKeys.get(prims)
    if (key === undefined) {
      key = JSON.stringify(prims)
      this.drawingKeys.set(prims, key)
    }
    return key
  }

  /** A drawing painted, once for as long as it is drawn the same. */
  private paint(key: string, prims: Primitive[]): Painted | null {
    if (!this.painted.has(key)) {
      const made = paintDrawing(prims)
      this.painted.set(key, made && { ...made, ink: new THREE.MeshBasicMaterial({ map: made.texture, side: THREE.DoubleSide }) })
    }
    return this.painted.get(key) ?? null
  }

  /** A material shared by every solid that wants it. */
  private material(key: string, make: () => THREE.Material): THREE.Material {
    let material = this.materials.get(key)
    if (!material) {
      material = make()
      this.materials.set(key, material)
    }
    return material
  }

  /** One solid made to be drawn, with the drawings painted on it; null for one with no volume. */
  private piece(solid: Solid, drawings: Partial<Record<Slot, string>>): Piece | null {
    const painted: Partial<Record<Slot, Painted>> = {}
    for (const slot of SLOTS) {
      const key = drawings[slot]
      const done = key === undefined ? null : this.paint(key, solid.drawings![slot]!)
      if (done) painted[slot] = done
    }
    const geometry = solidGeometry(solid, painted)
    if (!geometry) return null
    // What gives light is as bright whatever lights it.
    const shaded = this.material(`shaded ${solid.finish ?? solid.role}`, () =>
      solid.finish === 'light'
        ? new THREE.MeshBasicMaterial({ color: FINISHES.light.shaded, side: THREE.DoubleSide })
        : new THREE.MeshLambertMaterial({ color: solid.finish ? FINISHES[solid.finish].shaded : COLOURS[solid.role], side: THREE.DoubleSide, ...(solid.role === 'glass' ? { transparent: true, opacity: 0.55 } : {}) }),
    )
    // In the pass of drawings, a slab of a finish is its tone, which every look shows: a black hob reads as one far off.
    const plain = solid.finish ? this.material(`ink ${solid.finish}`, () => new THREE.MeshBasicMaterial({ color: FINISHES[solid.finish!].ink, side: THREE.DoubleSide })) : this.white
    const inks = [plain, ...SLOTS.map((slot) => painted[slot]?.ink ?? plain)]
    return { geometry, shaded, inks, drawings: Object.values(drawings) as string[], node: solid.node, hidden: false, fade: 1 }
  }

  /** Takes a mesh out of the view and frees its geometry; the materials it used are shared. */
  private drop(drawn: Drawn): void {
    for (const { scene, mesh } of drawn.meshes) scene.remove(mesh)
    drawn.geometry.dispose()
  }

  /**
   * The pieces drawn together: in each pass, one mesh for each material, made of the faces of every
   * piece that takes it. Made again when the pieces change, not as the view turns.
   */
  private batch(): void {
    for (const drawn of this.batches) this.drop(drawn)
    this.batches = []
    const all = [...this.pieces.values()].filter((piece) => !piece.hidden)
    const whole = (piece: Piece) => ({ geometry: piece.geometry, start: 0, count: piece.geometry.getAttribute('position').count })
    // Those of each level seen through apart, at how opaque it is (`layers`), to be drawn over the solid ones.
    this.layers = [...new Set(all.map((piece) => piece.fade).filter((fade) => fade < 1))].sort((a, b) => b - a)
    for (const fade of [1, ...this.layers]) {
      const pieces = all.filter((piece) => piece.fade === fade)
      const add = (scene: THREE.Scene, material: THREE.Material | null, parts: ReturnType<typeof whole>[]) => {
        if (parts.length === 0) return
        const geometry = merged(parts)
        const mesh = material ? new THREE.Mesh(geometry, material) : new THREE.Mesh(geometry)
        mesh.userData.fade = fade
        // In the light of a sun: everything takes shade, and all but glass casts it, and a level seen through.
        if (scene === this.shadedScene) {
          mesh.receiveShadow = true
          mesh.castShadow = fade === 1 && material !== this.materials.get('shaded glass')
        }
        scene.add(mesh)
        this.batches.push({ geometry, meshes: [{ scene, mesh }] })
      }
      add(this.scene, null, pieces.map(whole))
      const shaded = new Map<THREE.Material, ReturnType<typeof whole>[]>()
      const inks = new Map<THREE.Material, ReturnType<typeof whole>[]>()
      for (const piece of pieces) {
        const list = shaded.get(piece.shaded) ?? []
        list.push(whole(piece))
        shaded.set(piece.shaded, list)
        for (const group of piece.geometry.groups) {
          const material = piece.inks[group.materialIndex ?? 0]
          const list = inks.get(material) ?? []
          list.push({ geometry: piece.geometry, start: group.start, count: group.count })
          inks.set(material, list)
        }
      }
      for (const [material, parts] of shaded) add(this.shadedScene, material, parts)
      for (const [material, parts] of inks) add(this.inkScene, material, parts)
      // What gives light glows on the solid levels only: one seen through is an X-ray of its lines.
      if (fade === 1) {
        const light = this.materials.get('shaded light')
        add(this.glowScene, this.whiteOver, pieces.filter((piece) => piece.shaded === light).map(whole))
      }
    }
  }

  /** Only the meshes of the solid levels shown, and those of the level seen through at `fade` (`only`: those alone, nothing else). */
  private showLayer(fade: number | null, only = false): void {
    for (const scene of [this.scene, this.shadedScene, this.inkScene]) {
      for (const child of scene.children) {
        if (!(child instanceof THREE.Mesh)) continue
        const of = (child.userData.fade as number | undefined) ?? 1
        child.visible = only ? of === fade : of === 1 || of === fade
      }
    }
  }

  /**
   * The shaders of every pass compiled before the view is first drawn, by the graphics driver
   * beside the page (`compileAsync`, with KHR_parallel_shader_compile where the browser has it):
   * left to the first drawing, they held the page for a third of a second, in the middle of a pan
   * when one had started. Each pass is compiled as it is drawn (into a target or onto the screen,
   * lit by the scene it draws), else the drawing would compile it again. Whatever does not match
   * (a colour first seen later, the sun's shadow map) is compiled when drawn, as before.
   */
  async prepare(): Promise<void> {
    const r = this.renderer
    const plane = new THREE.PlaneGeometry(1, 1)
    const holding = (materials: THREE.Material[], receive = false) => {
      const scene = new THREE.Scene()
      for (const material of materials) {
        const mesh = new THREE.Mesh(plane, material)
        mesh.receiveShadow = receive
        scene.add(mesh)
      }
      return scene
    }
    const waits: Promise<unknown>[] = []
    try {
      r.setRenderTarget(this.target)
      waits.push(r.compileAsync(holding([this.normalMaterial, this.black]), this.eye, this.scene))
      r.setRenderTarget(this.maskTarget)
      waits.push(r.compileAsync(holding([this.whiteOver]), this.eye, this.maskScene))
      r.setRenderTarget(this.peels[0])
      waits.push(r.compileAsync(holding([this.peelMaterial]), this.eye, this.scene))
      r.setRenderTarget(this.shadedTarget)
      waits.push(r.compileAsync(this.shadedScene, this.eye))
      waits.push(r.compileAsync(holding([this.depthOnly, this.shadeOnly], true), this.eye, this.shadedScene))
      r.setRenderTarget(this.inkTarget)
      waits.push(r.compileAsync(this.inkScene, this.eye))
      r.setRenderTarget(null)
      waits.push(r.compileAsync(this.quadScene, this.quadCamera))
      await Promise.all(waits)
      // The last pass drawn once onto the canvas, a few pixels large: drawn first at full size, it
      // held the graphics card for seconds on Direct3D (6 s for a building of 100 flats, on a
      // GeForce), and nothing on the screen moved, the loader's cube and its bar included (the
      // owner's report); drawn small first, then large, it takes milliseconds.
      r.setSize(8, 8, false)
      r.render(this.quadScene, this.quadCamera)
    } finally {
      r.setRenderTarget(null)
      plane.dispose()
    }
  }

  /**
   * Sends the drawings painted on the pieces, and the plans laid flat, to the graphics card before
   * the view is first drawn, a few each frame, so that the screen goes on moving (the loader's cube
   * and bar). Left to the first drawing, they were all sent at once after the loader had gone, and
   * the screen stayed blank and still for seconds (the owner's report). `progress` is told the share
   * sent; `stopped` says when it is no longer wanted. Those sent already are not sent again.
   */
  async upload(progress: (share: number) => void, stopped: () => boolean): Promise<void> {
    const pixels = (texture: THREE.Texture) => {
      const image = texture.image as { width?: number; height?: number } | null
      return Math.max(1, (image?.width ?? 1) * (image?.height ?? 1))
    }
    const todo = [...[...this.painted.values()].map((painted) => painted?.texture), ...this.sheets.map((sheet) => sheet.texture)].filter((texture): texture is THREE.CanvasTexture => texture !== undefined && !this.sent.has(texture))
    const total = todo.reduce((sum, texture) => sum + pixels(texture), 0)
    let [done, frame] = [0, 0]
    for (const texture of todo) {
      if (frame >= SENT_A_FRAME) {
        progress(done / total)
        await new Promise((go) => requestAnimationFrame(go))
        if (stopped()) return
        frame = 0
      }
      this.renderer.initTexture(texture)
      this.sent.add(texture)
      done += pixels(texture)
      frame += pixels(texture)
    }
    progress(1)
  }

  /**
   * Lights the nodes `ids` where the view shows them, tinted (unless not `tinted`) and outlined in `accent` (a CSS colour);
   * none, nothing. The pictures saved and copied are drawn by a view of their own, with none.
   */
  setSelected(ids: Iterable<string>, accent?: string, tinted = true): void {
    this.selected = new Set(ids)
    this.quad.material.uniforms.tint.value = tinted ? 0.28 : 0
    if (accent) this.quad.material.uniforms.accent.value.setStyle(accent, THREE.LinearSRGBColorSpace)
    this.light()
  }

  /** The mesh of the pieces of the nodes selected, made again when they or the pieces change. */
  private light(): void {
    if (this.chosen) this.drop(this.chosen)
    this.chosen = null
    if (this.selected.size === 0) return
    const parts = [...this.pieces.values(), ...this.sheets.map((sheet) => ({ node: sheet.node, geometry: sheet.drawn.geometry, hidden: false }))]
      .filter((piece) => !piece.hidden && this.selected.has(piece.node))
      .map((piece) => ({ geometry: piece.geometry, start: 0, count: piece.geometry.getAttribute('position').count }))
    if (parts.length === 0) return
    const geometry = merged(parts)
    const mesh = new THREE.Mesh(geometry, this.whiteOver)
    this.maskScene.add(mesh)
    this.chosen = { geometry, meshes: [{ scene: this.maskScene, mesh }] }
  }

  /**
   * Puts the solids of the plan in the view, in place of those it had: those it had already, the
   * same in every way, are kept as they were made. Without `ground`, they stand in white. Those in
   * `hidden` are not drawn, and kept if they were made: a level left out and shown again is drawn
   * at once, not made again (the page's 3D). Those in `fades` are seen through, as opaque as it says.
   * The ground lies at `groundAt` (`groundOf`): under the lowest level shown, not under the one looked from.
   */
  setSolids(solids: Solid[], ground = true, hidden?: ReadonlySet<Solid>, fades?: ReadonlyMap<Solid, number>, groundAt = 0): void {
    const pieces = new Map<string, Piece>()
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
    for (const solid of solids) {
      const { same, drawings } = this.keyed(solid)
      // Two solids the same in every way are two pieces all the same.
      let key = same
      for (let n = 2; pieces.has(key); n++) key = `${same}#${n}`
      const kept = this.pieces.get(key)
      const out = hidden?.has(solid) ?? false
      // One not drawn is made once it is shown: kept, not made beforehand.
      if (out && !kept) continue
      const piece = kept ?? this.piece(solid, drawings)
      if (kept) this.pieces.delete(key)
      if (!piece) continue
      // The same solid may now be another node's (one replaced by another just like it).
      piece.node = solid.node
      piece.hidden = out
      piece.fade = fades?.get(solid) ?? 1
      pieces.set(key, piece)
      if (piece.hidden) continue
      for (const p of solid.outline) [minX, minY, maxX, maxY] = [Math.min(minX, p.x), Math.min(minY, p.y), Math.max(maxX, p.x), Math.max(maxY, p.y)]
    }
    const shown = hidden && hidden.size > 0 ? solids.filter((solid) => !hidden.has(solid)) : solids
    // What the plan no longer holds is let go, and the drawings no solid shows any more.
    for (const piece of this.pieces.values()) piece.geometry.dispose()
    this.pieces = pieces
    this.batch()
    this.light()
    const used = new Set([...pieces.values()].flatMap((piece) => piece.drawings))
    for (const [key, painted] of this.painted) {
      if (used.has(key)) continue
      painted?.texture.dispose()
      painted?.ink.dispose()
      this.painted.delete(key)
    }
    // The ground, well beyond what is drawn, open where a stair goes down through the floor.
    if (this.ground) this.drop(this.ground)
    this.ground = null
    if (!Number.isFinite(minX)) [minX, minY, maxX, maxY] = [-5000, -5000, 5000, 5000]
    const span = Math.max(maxX - minX, maxY - minY, 10000) * 6
    const wells = shown.filter((solid) => solid.role === 'shaft').flatMap((solid) => solid.holes ?? [])
    if (ground) {
      const geometry = groundGeometry((minX + maxX) / 2, (minY + maxY) / 2, span, wells, groundAt)
      const groundShaded = this.material('ground', () => new THREE.MeshLambertMaterial({ color: COLOURS.ground }))
      this.ground = {
        geometry,
        meshes: [
          { scene: this.scene, mesh: new THREE.Mesh(geometry) },
          { scene: this.shadedScene, mesh: new THREE.Mesh(geometry, groundShaded) },
          { scene: this.inkScene, mesh: new THREE.Mesh(geometry, this.white) },
        ],
      }
      for (const { scene, mesh } of this.ground.meshes) scene.add(mesh)
      this.ground.meshes[1].mesh.receiveShadow = true
    }
    this.corners = shown.flatMap((solid) => solid.outline)
    this.box = { minX, minY, maxX, maxY, bottom: groundAt, top: shown.reduce((most, solid) => Math.max(most, solid.top), groundAt) || 3000 }
    this.placeSun()
    // Their lamps, placed when the view is drawn, near the eye; and their shade made again with the solids'.
    this.lamps = shown.filter((solid) => solid.finish === 'light' && solid.outline.length >= 3 && (fades?.get(solid) ?? 1) === 1).flatMap(lampsOf)
    this.lampsPlaced = ''
  }

  /**
   * What a solid is drawn as, as text (two solids the same in every way are two pieces all the
   * same), and the drawings painted on it, by face.
   */
  private keyed(solid: Solid): { same: string; drawings: Partial<Record<Slot, string>> } {
    // A slab of a finish of its own (a hob's glass, a tap) is its shape and its tone: nothing is painted on it.
    const drawings: Partial<Record<Slot, string>> = {}
    if (solid.drawings && !solid.finish) {
      for (const slot of SLOTS) {
        const prims = solid.drawings[slot]
        if (prims && prims.length > 0) drawings[slot] = this.keyOf(prims)
      }
    }
    let same = this.solidKeys.get(solid)
    if (same === undefined) {
      const { origin, along, facing, base } = solid.drawings ?? {}
      same = JSON.stringify([solid.role, solid.finish, solid.outline, solid.holes, solid.upper, solid.bottom, solid.top, solid.bottoms, solid.tops, origin, along, facing, base, drawings])
      this.solidKeys.set(solid, same)
    }
    return { same, drawings }
  }

  /**
   * Makes beforehand, a slice at a time, the pieces `setSolids` will need for `solids` (`hidden` as
   * it will be given them), so that it then makes none and holds the page only to put them
   * together: between two slices the browser draws (a loader) and takes the clicks. `progress` is
   * told the share made; `stopped` says when what it makes them for is no longer wanted. Two
   * solids the same in every way are all of no volume or none.
   */
  async makePieces(solids: Solid[], hidden: ReadonlySet<Solid> | undefined, progress: (share: number) => void, stopped: () => boolean): Promise<void> {
    const taken = new Set<string>()
    const todo: { solid: Solid; drawings: Partial<Record<Slot, string>>; key: string }[] = []
    for (const solid of solids) {
      const { same, drawings } = this.keyed(solid)
      let key = same
      for (let n = 2; taken.has(key); n++) key = `${same}#${n}`
      const kept = this.pieces.has(key)
      if (!kept && hidden?.has(solid)) continue
      taken.add(key)
      if (!kept) todo.push({ solid, drawings, key })
    }
    if (todo.length > 0) progress(0)
    let slice = performance.now()
    for (let i = 0; i < todo.length; i++) {
      if (performance.now() - slice > SLICE) {
        progress(i / todo.length)
        await new Promise((go) => setTimeout(go, 0))
        if (stopped()) return
        slice = performance.now()
      }
      const { solid, drawings, key } = todo[i]
      if (this.pieces.has(key)) continue
      const piece = this.piece(solid, drawings)
      if (!piece) continue
      piece.node = solid.node
      this.pieces.set(key, piece)
    }
    progress(1)
  }

  /**
   * Lays `sheets` in the view in place of those it had: white in the shaded pass, their picture in
   * the pass of drawings, so that they show it in lines and in clay alike, outlined where they end.
   */
  setSheets(sheets: Sheet[]): void {
    for (const sheet of this.sheets) {
      this.drop(sheet.drawn)
      sheet.texture.dispose()
      sheet.ink.dispose()
    }
    this.sheets = sheets.map(({ node, picture, rect, shapes, holes, height }) => {
      const geometry = sheetGeometry(
        shapes ?? [
          [
            { x: rect.x, y: rect.y },
            { x: rect.x + rect.w, y: rect.y },
            { x: rect.x + rect.w, y: rect.y + rect.h },
            { x: rect.x, y: rect.y + rect.h },
          ],
        ],
        rect,
        height,
        holes,
      )
      const texture = new THREE.CanvasTexture(picture)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = 8
      const ink = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide })
      const drawn: Drawn = {
        geometry,
        meshes: [
          { scene: this.scene, mesh: new THREE.Mesh(geometry) },
          { scene: this.shadedScene, mesh: new THREE.Mesh(geometry, this.white) },
          { scene: this.inkScene, mesh: new THREE.Mesh(geometry, ink) },
        ],
      }
      for (const { scene, mesh } of drawn.meshes) scene.add(mesh)
      const all = shapes?.flat() ?? []
      const corners =
        all.length > 0
          ? [
              { x: Math.min(...all.map((p) => p.x)), y: Math.min(...all.map((p) => p.y)) },
              { x: Math.max(...all.map((p) => p.x)), y: Math.max(...all.map((p) => p.y)) },
            ]
          : [
              { x: rect.x, y: rect.y },
              { x: rect.x + rect.w, y: rect.y + rect.h },
            ]
      return { node, drawn, texture, ink, corners, height }
    })
    this.light()
  }

  /**
   * Draws the view from `camera`, `width` by `height` pixels, drawn as `look` says, its lines
   * `spread` pixels thick: as many as the picture is larger than it will be shown.
   */
  render(camera: Camera, look: Look, width: number, height: number, spread = 1): void {
    width = Math.max(1, Math.round(width))
    height = Math.max(1, Math.round(height))
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(width, height, false)
    for (const target of [this.target, this.shadedTarget, this.inkTarget, this.maskTarget, this.layerTarget, this.solidTarget, ...this.peels, this.glowTarget]) target.setSize(width, height)
    const aspect = width / height
    // Three.js takes the angle from top to bottom; a viewpoint says it from left to right.
    const across = (fovOf(camera) * Math.PI) / 180
    this.eye.fov = (2 * Math.atan(Math.tan(across / 2) / aspect) * 180) / Math.PI
    this.eye.aspect = aspect
    const h = eyeHeightOf(camera)
    const look3 = lookOf(camera) ?? { x: 0, y: -1 }
    this.eye.position.set(camera.a.x, h, camera.a.y)
    this.eye.up.set(0, 1, 0)
    // Tilted, it looks up or down from level; its verticals then converge, as in a photograph.
    this.eye.lookAt(camera.a.x + look3.x * 1000, h + Math.tan((pitchOf(camera) * Math.PI) / 180) * 1000, camera.a.y + look3.y * 1000)
    // As far as the furthest of what it is given, past 200 m: a building seen whole from far off was cut away, all of it.
    let furthest = 0
    for (const p of [...this.corners, ...this.sheets.flatMap((sheet) => sheet.corners)]) furthest = Math.max(furthest, Math.hypot(p.x - camera.a.x, p.y - camera.a.y))
    const far = Math.max(FAR, (furthest + Math.abs(h) + this.box.top - this.box.bottom) * 1.2)
    // And from as near as the nearest of it: from far off, a near plane of 10 cm left too little
    // depth to tell a plan laid on a floor from the ceiling 2 cm under it, which showed through it.
    const around: { minX: number; minY: number; maxX: number; maxY: number } = { ...this.box }
    for (const p of this.sheets.flatMap((sheet) => sheet.corners)) [around.minX, around.minY, around.maxX, around.maxY] = [Math.min(around.minX, p.x), Math.min(around.minY, p.y), Math.max(around.maxX, p.x), Math.max(around.maxY, p.y)]
    const top = Math.max(this.box.top, ...this.sheets.map((sheet) => sheet.height))
    const aside = Math.hypot(Math.max(0, around.minX - camera.a.x, camera.a.x - around.maxX), Math.max(0, around.minY - camera.a.y, camera.a.y - around.maxY))
    const near = Math.max(NEAR, 0.5 * Math.hypot(aside, Math.max(0, h - top)))
    this.eye.near = near
    this.eye.far = far
    this.quad.material.uniforms.near.value = near
    this.quad.material.uniforms.far.value = far
    this.peelMaterial.uniforms.near.value = near
    this.peelMaterial.uniforms.far.value = far
    this.peelMaterial.uniforms.texel.value.set(1 / width, 1 / height)
    this.eye.updateProjectionMatrix()

    const pass = (scene: THREE.Scene, target: THREE.WebGLRenderTarget, clear: number) => {
      this.renderer.setRenderTarget(target)
      this.renderer.setClearColor(clear, 1)
      this.renderer.clear()
      this.renderer.render(scene, this.eye)
    }
    const uniforms = this.quad.material.uniforms
    // A depth map goes from white at the eye to black at the furthest corner ahead of it.
    let reach = 2000
    for (const p of this.corners) {
      const [dx, dy] = [p.x - camera.a.x, p.y - camera.a.y]
      if (dx * look3.x + dy * look3.y > 0) reach = Math.max(reach, Math.hypot(dx, dy) * 1.05)
    }
    uniforms.reach.value = reach
    uniforms.texel.value.set(1 / width, 1 / height)
    uniforms.look.value = look === 'lines' ? 0 : look === 'clay' ? 1 : 2
    // Whole pixels: compared at uneven distances on each side, a flat surface seen at a slant would show lines.
    uniforms.spread.value = Math.max(1, Math.round(spread))
    /** Every pass drawn of what is shown, then put together on the screen: over what it has (`fade`, a level seen through) or in its place. */
    const drawn = (fade: number | null) => {
      this.scene.overrideMaterial = this.normalMaterial
      pass(this.scene, this.target, 0x8080ff)
      // After dark, lines are laid over the light the lamps give, as shaded.
      const dark = look === 'lines' && this.dusk !== 'day'
      if (look === 'clay' || dark) pass(this.shadedScene, this.shadedTarget, 0xffffff)
      // In lines, the sun's shade: the depth of what is nearest, then the shade on it alone.
      const shadowed = look === 'lines' && this.sunLight.castShadow
      if (shadowed) {
        this.shadedScene.overrideMaterial = this.depthOnly
        pass(this.shadedScene, this.shadedTarget, 0xffffff)
        this.shadedScene.overrideMaterial = this.shadeOnly
        this.renderer.autoClear = false
        this.renderer.render(this.shadedScene, this.eye)
        this.renderer.autoClear = true
        this.shadedScene.overrideMaterial = null
      }
      if (look !== 'depth') pass(this.inkScene, this.inkTarget, 0xffffff)
      // What is selected: the whole view in black, its faces nearest, then the selected over it in white where they are seen.
      const marked = this.chosen !== null
      if (marked) {
        this.scene.overrideMaterial = this.black
        pass(this.scene, this.maskTarget, 0x000000)
        this.renderer.autoClear = false
        this.renderer.render(this.maskScene, this.eye)
        this.renderer.autoClear = true
      }
      // What gives light, on the solid levels: the whole view in black, its faces nearest, then what glows over it in white where it is seen.
      const glowing = fade === null && look !== 'depth' && this.glowScene.children.length > 0
      if (glowing) {
        this.scene.overrideMaterial = this.black
        pass(this.scene, this.glowTarget, 0x000000)
        this.renderer.autoClear = false
        this.renderer.render(this.glowScene, this.eye)
        this.renderer.autoClear = true
      }
      // A level seen through: where its faces are nearest, the same way.
      if (fade !== null) {
        this.scene.overrideMaterial = this.black
        pass(this.scene, this.layerTarget, 0x000000)
        this.showLayer(fade, true)
        this.scene.overrideMaterial = this.whiteOver
        this.renderer.autoClear = false
        this.renderer.render(this.scene, this.eye)
        this.renderer.autoClear = true
        this.showLayer(fade)
      }
      this.scene.overrideMaterial = this.normalMaterial
      uniforms.marked.value = marked
      uniforms.shadowed.value = shadowed || dark
      uniforms.glowing.value = glowing
      uniforms.layered.value = fade !== null
      uniforms.fade.value = fade ?? 1
      this.renderer.setRenderTarget(null)
      if (fade === null) {
        this.renderer.setClearColor(0xffffff, 1)
        this.renderer.clear()
      }
      this.renderer.autoClear = false
      this.renderer.render(this.quadScene, this.quadCamera)
      this.renderer.autoClear = true
    }
    /**
     * The lines of the level seen through at `fade` behind its nearest faces, a layer at a time, each
     * past the one before (the first, past what `drawn` left in the depth: the nearest of it and of
     * the solid levels), and short of the solid levels: an X-ray of it, which a solid level in front hides.
     */
    const peeled = (fade: number) => {
      const lines = uniforms.normals.value
      const depths = uniforms.depths.value
      this.showLayer(fade, true)
      this.scene.overrideMaterial = this.peelMaterial
      uniforms.lining.value = true
      uniforms.glowing.value = false
      uniforms.marked.value = false
      uniforms.layered.value = false
      let before = this.target.depthTexture
      for (let i = 0; i < PEELS; i++) {
        const target = this.peels[i % 2]
        this.peelMaterial.uniforms.before.value = before
        pass(this.scene, target, 0x8080ff)
        uniforms.normals.value = target.texture
        uniforms.depths.value = target.depthTexture
        this.renderer.setRenderTarget(null)
        this.renderer.autoClear = false
        this.renderer.render(this.quadScene, this.quadCamera)
        this.renderer.autoClear = true
        before = target.depthTexture
      }
      uniforms.normals.value = lines
      uniforms.depths.value = depths
      uniforms.lining.value = false
      this.scene.overrideMaterial = this.normalMaterial
    }
    // The solid levels; then each level seen through drawn with them, laid over that picture where
    // it is nearest: what is behind it shows through it, what is in front of it hides it; then its
    // lines behind its nearest faces, as an X-ray.
    this.placeLamps(this.eye.position)
    this.showLayer(null)
    drawn(null)
    const xray = this.layers.length > 0 && look !== 'depth'
    if (xray) {
      this.scene.overrideMaterial = this.depthOnly
      pass(this.scene, this.solidTarget, 0xffffff)
      this.scene.overrideMaterial = this.normalMaterial
    }
    for (const fade of this.layers) {
      this.showLayer(fade)
      drawn(fade)
      if (xray) peeled(fade)
    }
    this.showLayer(null)
  }

  /**
   * Where a point of the plan at (x, y), `h` mm above the floor, is in the picture last drawn: from 0
   * to 1 across and down; null behind the eye.
   */
  project(x: number, y: number, h: number): { u: number; v: number } | null {
    const p = new THREE.Vector3(x, h, y).project(this.eye)
    return p.z > 1 ? null : { u: (p.x + 1) / 2, v: (1 - p.y) / 2 }
  }

  dispose(): void {
    this.setSolids([])
    this.setSheets([])
    if (this.ground) this.drop(this.ground)
    for (const material of this.materials.values()) material.dispose()
    for (const painted of this.painted.values()) {
      painted?.texture.dispose()
      painted?.ink.dispose()
    }
    if (this.chosen) this.drop(this.chosen)
    for (const target of [this.target, this.shadedTarget, this.inkTarget, this.maskTarget, this.layerTarget, this.solidTarget, ...this.peels, this.glowTarget]) target.dispose()
    this.peelMaterial.dispose()
    this.black.dispose()
    this.whiteOver.dispose()
    this.depthOnly.dispose()
    this.shadeOnly.dispose()
    this.sunLight.dispose()
    for (const light of this.spots) light.dispose()
    this.quad.geometry.dispose()
    this.quad.material.dispose()
    this.normalMaterial.dispose()
    this.white.dispose()
    this.renderer.dispose()
  }
}
