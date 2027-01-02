import * as THREE from "three"

/**
 * The square, in metres: x to the right, z towards us, y up. Everything that
 * stands still, as one mesh, and the ground it stands on.
 */
export const BACK = -13
export const FOUNTAIN = { x: 8.2, z: -4.6, r: 3.0 } as const
export const KIOSK = { x: -11.5, z: -6.6, r: 1.55 } as const
export const LAMPS: readonly (readonly [number, number])[] = [[-5.6, -8.2], [2.2, -8.2], [14.6, 1.6], [-14.2, 1.6], [3.4, 4.6], [-6.6, 4.6]]
/** Things to walk round: x, z, radius. */
export const ROUND: readonly (readonly [number, number, number])[] = [[FOUNTAIN.x, FOUNTAIN.z, FOUNTAIN.r + 0.25], [KIOSK.x, KIOSK.z, KIOSK.r + 0.2], ...LAMPS.map(([x, z]) => [x, z, 0.45] as const)]
/** The part of the ground that remembers being wet: left, far, width, depth. */
export const FIELD = [-24, -17, 48, 30] as const

export const SUN = new THREE.Vector3(-0.74, 0.56, -0.30).normalize()
const v3 = (v: THREE.Vector3) => `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`
export const LIGHT = /* glsl */ `
const vec3 SUN = ${v3(SUN)};
const vec3 SUNLIT = vec3(4.7, 3.85, 2.75);
/** A washed sky with bright clouds in it. */
vec3 heaven(vec3 d) {
  float h = max(d.y, 0.0), s = max(dot(d, SUN), 0.0);
  vec3 c = mix(vec3(0.80, 0.86, 0.92), vec3(0.24, 0.42, 0.72), 1.0 - exp(-h * 2.2));
  return c + vec3(1.0, 0.78, 0.50) * (0.5 * pow(s, 5.0) + 1.4 * pow(s, 40.0));
}
uniform vec4 uRain[3]; uniform float uNow;
/** How hard it rains on a place: each shower is a ragged disc. */
float pour(vec2 p) {
  if (p.y < ${BACK.toFixed(1)}) return 0.0; float m = 0.0;
  for (int i = 0; i < 3; i++) { vec4 r = uRain[i]; vec2 d = p - r.xy; float a = atan(d.y, d.x), l = length(d) * (1.0 + 0.07 * sin(a * 3.0 + uNow * 0.7) + 0.05 * sin(a * 5.0 - uNow)); m = max(m, r.w * (1.0 - smoothstep(r.z * 0.62, r.z, l))); }
  return m;
}
/** And how much of the sun its cloud takes, which reaches a little further. */
float gloom(vec2 p) { float m = 0.0; for (int i = 0; i < 3; i++) { vec4 r = uRain[i]; m = max(m, min(r.w, 1.0) * (1.0 - smoothstep(r.z * 0.55, r.z * 1.5, length(p - r.xy)))); } return m; }
`
/** The weather over a place, read from the ground's memory of it: b how hard it rains, a how much cloud. */
export const AIR = /* glsl */ `uniform sampler2D tWet; uniform vec4 uField; vec4 air(vec2 p) { return texture(tWet, (p - uField.xy) / uField.zw); }`
export const SHADE = /* glsl */ `uniform highp sampler2DShadow tShade; uniform mat4 uShade;
/** A house out of the picture to the left keeps the near corner in the shade. */
float block(vec3 p) { float t = (p.x + 25.0) / 0.7592, y = p.y + t * 0.5745, z = p.z - t * 0.3078, top = 15.6 + 1.5 * step(3.4, z) - 1.5 * step(5.2, z) + 0.9 * step(-3.6, z) * step(z, -2.9); float w = 0.012 * t; return max(1.0 - smoothstep(-5.4 - w, -5.4 + w, z), smoothstep(top - w, top + w, y)); }
float lit(vec3 p) {
  float b = block(p); if (b < 0.01) return 0.0;
  vec3 q = (uShade * vec4(p, 1.0)).xyz * 0.5 + 0.5; if (any(greaterThan(abs(q - 0.5), vec3(0.499)))) return b;
  float s = 0.0, k = 1.4 / 2048.0;
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) s += texture(tShade, vec3(q.xy + (vec2(i, j) - 0.5) * k, q.z));
  return b * s / 4.0;
}
`

/** Skins of what stands still. */
const SKIN = { wall: 0, trim: 1, shutter: 2, glass: 3, inside: 4, stone: 5, iron: 6, green: 7, awning: 8, water: 9, brass: 10, lampglass: 11 } as const
type Skin = keyof typeof SKIN

export function squareMesh() {
  const pos: number[] = [], nor: number[] = [], skin: number[] = [], index: number[] = []
  const add = (g: THREE.BufferGeometry, kind: Skin) => {
    const p = g.getAttribute("position"), n = g.getAttribute("normal"), a = pos.length / 3
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i))
      nor.push(n.getX(i), n.getY(i), n.getZ(i))
      skin.push(SKIN[kind])
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) index.push(a + g.index.getX(i))
    else for (let i = 0; i < p.count; i++) index.push(a + i)
    g.dispose()
  }
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, kind: Skin) => add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), kind)
  const turned = (x: number, y: number, z: number, rings: readonly (readonly [number, number])[], kind: Skin, sides = 32) => {
    // Each band keeps a slope of its own, so a rim stays a rim.
    for (let i = 0; i < rings.length - 1; i++) add(new THREE.LatheGeometry([new THREE.Vector2(...rings[i]), new THREE.Vector2(...rings[i + 1])], sides).translate(x, y, z), kind)
  }

  // The long house at the back: arches below, tall shuttered windows above.
  const bay = 3.6, bays = 15, left = (-bay * bays) / 2, top = 13
  const face = new THREE.Shape()
  face.moveTo(left, 0)
  const windows: [number, number, number][] = []
  for (let i = 0; i < bays; i++) {
    const c = left + bay * (i + 0.5), w = 1.3, spring = 2.75
    face.lineTo(c - w, 0)
    face.lineTo(c - w, spring)
    face.absarc(c, spring, w, Math.PI, 0, true)
    face.lineTo(c + w, 0)
    for (const y of [5.6, 9.4]) {
      windows.push([c, y, y > 8 ? 2.0 : 2.5])
      const h = y > 8 ? 2.0 : 2.5
      face.holes.push(new THREE.Path([[c - 0.6, y], [c + 0.6, y], [c + 0.6, y + h], [c - 0.6, y + h]].map(([a, b]) => new THREE.Vector2(a, b))))
    }
  }
  face.lineTo(-left, 0)
  face.lineTo(-left, top)
  face.lineTo(left, top)
  face.closePath()
  add(new THREE.ExtrudeGeometry(face, { depth: 0.7, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, BACK - 0.7), "wall")
  for (const [c, y, h] of windows) {
    box(c - 0.62, c + 0.62, y - 0.02, y + h + 0.02, BACK - 0.5, BACK - 0.45, "glass")
    box(c - 0.03, c + 0.03, y, y + h, BACK - 0.45, BACK - 0.40, "trim")
    for (const k of [0.36, 0.7]) box(c - 0.6, c + 0.6, y + h * k - 0.02, y + h * k + 0.02, BACK - 0.45, BACK - 0.41, "trim")
    box(c - 0.8, c + 0.8, y - 0.16, y, BACK, BACK + 0.16, "trim")
    for (const s of [-1, 1]) box(Math.min(c + s * 0.64, c + s * 1.2), Math.max(c + s * 0.64, c + s * 1.2), y, y + h, BACK, BACK + 0.06, "shutter")
    if (y < 8) {
      // A balcony: a slab and its bars.
      box(c - 0.95, c + 0.95, y - 0.30, y - 0.16, BACK, BACK + 0.62, "trim")
      for (let k = 0; k <= 12; k++) box(c - 0.9 + k * 0.15 - 0.012, c - 0.9 + k * 0.15 + 0.012, y - 0.16, y + 0.72, BACK + 0.56, BACK + 0.584, "iron")
      box(c - 0.93, c + 0.93, y + 0.70, y + 0.75, BACK + 0.55, BACK + 0.60, "iron")
    }
  }
  for (let i = 0; i <= bays; i++) {
    const c = left + bay * i
    box(c - 0.56, c + 0.56, 0, 0.5, BACK - 0.72, BACK + 0.07, "stone")
    box(c - 0.54, c + 0.54, 2.66, 2.82, BACK - 0.72, BACK + 0.07, "trim")
  }
  box(left, -left, 4.55, 4.85, BACK, BACK + 0.2, "trim")
  box(left, -left, 12.4, 13.2, BACK - 0.2, BACK + 0.5, "trim")
  // Under the arches: shops with their lights on.
  box(left, -left, 0, 4.6, BACK - 4.3, BACK - 4, "inside")
  box(left, -left, 4.3, 4.5, BACK - 4, BACK - 0.7, "trim")
  for (const i of [2, 5, 6, 10, 12]) {
    const c = left + bay * (i + 0.5), a = new THREE.BufferGeometry(), [y0, y1, z0, z1] = [3.25, 2.35, BACK + 0.02, BACK + 1.35]
    // An awning: a slope, and a flap along its front.
    a.setAttribute("position", new THREE.Float32BufferAttribute([c - 1.27, y0, z0, c + 1.27, y0, z0, c + 1.27, y1, z1, c - 1.27, y1, z1, c - 1.27, y1, z1, c + 1.27, y1, z1, c + 1.27, y1 - 0.26, z1 + 0.01, c - 1.27, y1 - 0.26, z1 + 0.01], 3))
    const l = Math.hypot(y0 - y1, z1 - z0), ny = (z1 - z0) / l, nz = (y0 - y1) / l
    a.setAttribute("normal", new THREE.Float32BufferAttribute([0, ny, nz, 0, ny, nz, 0, ny, nz, 0, ny, nz, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
    a.setIndex([0, 3, 2, 0, 2, 1, 4, 7, 6, 4, 6, 5])
    add(a, "awning")
    // Its cheeks, closed down to the flap.
    for (const s of [-1.27, 1.27]) {
      const cheek = new THREE.BufferGeometry()
      cheek.setAttribute("position", new THREE.Float32BufferAttribute([c + s, y0, z0, c + s, y1, z0, c + s, y1, z1], 3))
      cheek.setAttribute("normal", new THREE.Float32BufferAttribute([s, 0, 0, s, 0, 0, s, 0, 0].map(Math.sign), 3))
      cheek.setIndex([0, 1, 2])
      add(cheek, "awning")
    }
    for (const s of [-1.2, 1.2]) {
      // Its arms, down to the wall.
      const arm = new THREE.CylinderGeometry(0.022, 0.022, Math.hypot(1.3, 0.55), 5).rotateX(Math.atan2(1.3, 0.55)).translate(c + s, y1 - 0.25, (z0 + z1) / 2)
      add(arm, "iron")
    }
    box(c - 1.4, c + 1.27, y1 - 0.02, y1 + 0.02, z1 - 0.03, z1, "iron")
  }

  // The fountain: a low round basin, a foot, a bowl, a smaller one.
  const { x, z, r } = FOUNTAIN
  turned(x, 0, z, [[r, 0], [r, 0.10], [r - 0.10, 0.14], [r - 0.14, 0.44], [r - 0.02, 0.52], [r, 0.58], [r - 0.03, 0.62], [r - 0.34, 0.62], [r - 0.37, 0.58], [r - 0.37, 0.2]], "stone", 56)
  turned(x, 0, z, [[r - 0.36, 0.46], [0, 0.46]], "water", 40)
  turned(x, 0, z, [[0.62, 0.3], [0.62, 0.62], [0.50, 0.70], [0.30, 0.82], [0.24, 1.25], [0.34, 1.48], [0.9, 1.66], [1.22, 1.84], [1.26, 1.92], [1.20, 1.94], [1.10, 1.86]], "stone", 40)
  turned(x, 0, z, [[1.16, 1.88], [0, 1.88]], "water", 32)
  turned(x, 0, z, [[0.2, 1.8], [0.15, 2.0], [0.13, 2.45], [0.20, 2.58], [0.50, 2.70], [0.60, 2.80], [0.56, 2.82], [0.3, 2.76], [0.10, 2.84], [0.12, 3.0], [0.06, 3.14], [0, 3.16]], "stone", 28)

  // A kiosk: eight sides, a counter, a copper hat.
  const k = KIOSK
  turned(k.x, 0, k.z, [[1.34, 0], [1.34, 0.12], [1.28, 0.14], [1.28, 1.02], [1.42, 1.04], [1.42, 1.12], [1.22, 1.14]], "green", 8)
  turned(k.x, 0, k.z, [[1.18, 1.1], [1.18, 2.2]], "inside", 8)
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.0) / 8) * Math.PI * 2, px = k.x + Math.sin(a) * 1.25, pz = k.z + Math.cos(a) * 1.25
    box(px - 0.05, px + 0.05, 1.1, 2.3, pz - 0.05, pz + 0.05, "green")
  }
  turned(k.x, 0, k.z, [[1.28, 2.2], [1.34, 2.34], [1.80, 2.36], [1.82, 2.44], [1.35, 2.72], [0.95, 3.10], [0.50, 3.38], [0.30, 3.46], [0.28, 3.72], [0.36, 3.76], [0.16, 3.98], [0.05, 4.05], [0.03, 4.5], [0, 4.5]], "green", 8)

  // Street lamps: a foot, a post, a lantern.
  for (const [lx, lz] of LAMPS) {
    turned(lx, 0, lz, [[0.24, 0], [0.24, 0.10], [0.16, 0.16], [0.14, 0.60], [0.09, 0.70], [0.06, 0.85], [0.045, 3.1], [0.08, 3.16], [0.05, 3.24], [0.13, 3.34]], "iron", 12)
    turned(lx, 0, lz, [[0.13, 3.34], [0.22, 3.86]], "lampglass", 6)
    turned(lx, 0, lz, [[0.26, 3.84], [0.26, 3.89], [0.10, 4.08], [0.03, 4.12], [0.03, 4.24], [0, 4.25]], "iron", 6)
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), skin: new Float32Array(skin), index }
}

export const STILL_VERT = /* glsl */ `in float aSkin; uniform mat4 uVP; out vec3 vP; out vec3 vN; flat out float vS; void main() { vP = position; vN = normal; vS = aSkin; gl_Position = uVP * vec4(position, 1.0); }`
export const STILL_FRAG = (NOISE: string) => /* glsl */ `precision highp float; precision highp sampler2DShadow; in vec3 vP; in vec3 vN; flat in float vS; layout(location = 0) out vec4 o; uniform vec3 uEye; uniform float uFlip; ${NOISE} ${LIGHT} ${SHADE} ${AIR}
/** A step as soft as the pixel it falls in. */
float edge(float e, float x) { float w = clamp(fwidth(x) + fwidth(e), 1e-4, 0.25); return clamp((x - e) / w + 0.5, 0.0, 1.0); }
float hash1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
/** One look along whichever axis the face mostly points, and none at all for the picture in the wet stone. */
vec4 cloth1(vec3 p, vec3 n, float k) { if (uFlip > 0.5) return vec4(0.5); vec3 a = abs(n); vec2 q = a.y > a.x && a.y > a.z ? p.xz : a.x > a.z ? p.zy : p.xy; return textureLod(tGrain, q * k, max(0.0, log2(k * 14.0))); }
void main() {
  vec3 p = vP, n = normalize(vN), v = normalize(uEye - p); if (!gl_FrontFacing && vS > 7.5 && vS < 8.5) n = -n; int s = int(vS + 0.5);
  vec4 big = cloth1(p, n, 0.11), mid = cloth1(p + 3.0, n, 0.5), fine = cloth1(p, n, 2.6); vec3 c = vec3(0.5), glow = vec3(0.0); float shine = 0.03, rough = 20.0;
  float under = exp(-max(4.5 - p.y, 0.0) * 1.4) * step(p.y, 4.55);
  if (s == 0) { c = mix(vec3(0.58, 0.385, 0.325), vec3(0.655, 0.49, 0.425), big.x); c *= 0.80 + 0.36 * mid.x; c = mix(c, vec3(0.46, 0.37, 0.33), smoothstep(0.50, 0.72, mid.y) * 0.5); c *= 1.0 - 0.3 * under; if (p.z < ${(BACK - 0.02).toFixed(2)}) c *= 0.9; }
  else if (s == 1) c = vec3(0.60, 0.54, 0.45) * (0.78 + 0.4 * mid.y);
  else if (s == 2) { c = vec3(0.075, 0.19, 0.175) * (0.7 + 0.6 * big.y); c *= 0.62 + 0.38 * smoothstep(0.1, 0.5, abs(fract(p.y * 9.0) - 0.5) * 2.0); }
  else if (s == 3) { c = vec3(0.018, 0.022, 0.026); shine = 0.5; rough = 200.0; }
  else if (s == 4) {
    // Shop fronts: panes with warm light and things behind them, timber between.
    float bay = ${(3.6).toFixed(1)}, u = abs(n.z) > 0.5 && p.z < -12.0 ? fract(p.x / bay + 0.5) : fract(atan(p.x - ${KIOSK.x.toFixed(1)}, p.z - ${KIOSK.z.toFixed(1)}) * 1.2732), id = floor(p.x / bay + 0.5), y = p.y; float pane = edge(0.10, u) * edge(u, 0.90) * edge(0.55, y) * edge(y, 2.75) * edge(0.02, abs(u - 0.5));
    bool shop = p.z < -12.0; float t = hash1(id * 12.9), door = shop ? edge(abs(u - 0.5), 0.17) : 0.0, px = fwidth(p.x) + fwidth(p.y); vec3 timber = mix(vec3(0.055, 0.095, 0.075), vec3(0.13, 0.045, 0.03), edge(0.5, t)); vec3 warm = mix(vec3(1.0, 0.60, 0.27), vec3(1.0, 0.82, 0.58), t);
    c = mix(timber, vec3(0.015), pane);
    // Shelves of things, each its own size and colour; lamps above them; a door with a lit room behind it.
    float row = floor(y * 2.4), fy = fract(y * 2.4), cell = floor(u * 26.0), fx = fract(u * 26.0), h = hash1(cell + row * 7.3 + id * 31.0), h2 = hash1(h * 91.7 + cell); vec3 ware = 0.5 + 0.5 * cos(6.283 * (h2 + vec3(0.0, 0.30, 0.55))); ware = mix(vec3(0.55), ware, 0.65) * (0.35 + 0.6 * h);
    float there = edge(fy, 0.25 + 0.55 * h) * edge(0.07, fy) * smoothstep(0.0, 0.14, fx) * smoothstep(0.0, 0.14, 1.0 - fx) * edge(0.14, h2); vec3 room = mix(warm * 0.34, ware * warm * 0.55, there); room = mix(room, vec3(0.10, 0.05, 0.02), 1.0 - edge(0.07, fy)); room *= 0.55 + 0.75 * smoothstep(0.6, 2.7, y);
    if (shop && t > 0.36 && t < 0.70) { // A cafe: a long bar, bottles in a row, round lamps.
      float bar = 1.0 - edge(1.25, y), stool = (1.0 - smoothstep(0.10, 0.14, abs(fract(u * 7.0) - 0.5))) * edge(y, 1.0); room = mix(warm * (0.16 + 0.26 * smoothstep(1.0, 2.7, y)), vec3(0.16, 0.06, 0.025), bar); room = mix(room, vec3(0.03, 0.02, 0.015), stool); room = mix(room, ware * warm * 0.4, edge(1.25, y) * edge(y, 1.42 + 0.22 * h) * edge(0.25, fx) * edge(fx, 0.75)); }
    else if (shop && t >= 0.70) { // A tailor: coats on a rail, a few on stands.
      float cu = u * 11.0, ch = hash1(floor(cu) + id * 17.0), cw = abs(fract(cu) - 0.5), hang = edge(y, 2.05) * edge(0.85 + 0.35 * ch, y) * edge(cw, 0.20 + 0.20 * (1.0 - smoothstep(1.7, 2.05, y))); vec3 coat = mix(vec3(0.10, 0.11, 0.16), mix(vec3(0.42, 0.10, 0.07), vec3(0.45, 0.34, 0.20), hash1(ch * 7.0)), ch); room = mix(warm * 0.36, coat * 0.8 * (0.6 + 0.8 * (0.5 - cw)), hang); room = mix(room, vec3(0.02), edge(abs(y - 2.10), 0.02)); room *= 0.6 + 0.6 * smoothstep(0.6, 2.7, y); }
    vec3 hall = warm * (0.10 + 0.45 * smoothstep(0.4, 2.6, y)) * (0.75 + 0.25 * edge(0.5, fract(u * 9.0))); room = mix(room, hall, door); vec2 l = vec2((fract(u * 4.0) - 0.5) * 0.9, (y - 2.5) * 2.4); room += warm * 2.0 * exp(-dot(l, l) * 14.0);
    float frame = door * (1.0 - smoothstep(0.0, 0.02, abs(abs(u - 0.5) - 0.15))); glow = pane * room * (1.0 - frame); if (shop && y > 2.78 && y < 3.25) c = vec3(0.05, 0.035, 0.03) + vec3(0.42, 0.30, 0.10) * edge(0.45, hash1(floor(u * 40.0) + id)) * edge(abs(y - 3.0), 0.10) * edge(abs(u - 0.5), 0.28);
  }
  else if (s == 5) { c = vec3(0.56, 0.52, 0.45) * (0.66 + 0.5 * mid.y) * (0.84 + 0.3 * fine.y); c = mix(c, vec3(0.20, 0.21, 0.16), smoothstep(0.5, 0.7, cloth1(p * vec3(1.0, 0.3, 1.0), n, 1.0).x) * 0.5); shine = 0.04; }
  else if (s == 6) { c = vec3(0.030, 0.036, 0.034); shine = 0.10; rough = 40.0; }
  else if (s == 7) { c = vec3(0.030, 0.135, 0.095) * (0.8 + 0.4 * mid.y); if (p.y > 2.4) c = mix(vec3(0.20, 0.42, 0.34), vec3(0.11, 0.26, 0.21), 0.35 + 0.3 * mid.x); if (p.y < 1.0) { float a = atan(p.x - ${KIOSK.x.toFixed(1)}, p.z - ${KIOSK.z.toFixed(1)}) * 1.27324, e = 0.5 - abs(fract(a) - 0.5), b = min(e * 0.98, min(p.y - 0.14, 0.98 - p.y)); c *= 1.0 - 0.5 * (1.0 - smoothstep(0.006, 0.016, abs(b - 0.11))); c *= b > 0.11 ? 0.84 : 1.0; c *= 1.0 - 0.35 * (1.0 - smoothstep(0.1, 0.45, p.y)); }
    if (p.y > 2.4) { float a = atan(p.x - ${KIOSK.x.toFixed(1)}, p.z - ${KIOSK.z.toFixed(1)}) * 1.27324, e = abs(fract(a + 0.5) - 0.5), r = length(p.xz - vec2(${KIOSK.x.toFixed(1)}, ${KIOSK.z.toFixed(1)})) * 0.785, rib = 1.0 - smoothstep(0.022, 0.04, e * r), seam = 1.0 - smoothstep(0.006, 0.016, abs(abs(fract(a) - 0.5) - 0.17) * r); c *= 1.0 - 0.45 * seam; c = mix(c, c * 1.35, rib); c *= 1.0 - 0.45 * smoothstep(0.045, 0.055, e * r) * (1.0 - smoothstep(0.06, 0.09, e * r)); c = mix(c, vec3(0.055, 0.075, 0.06), 0.55 * smoothstep(0.45, 0.7, texture(tGrain, vec2(a * 2.1, p.y * 0.16)).y)); } shine = 0.07; rough = 60.0; }
  else if (s == 8) { if (p.y < 2.35 - 0.15 - 0.10 * abs(sin(p.x * 7.854))) discard; float id = floor(p.x / 3.6 + 0.5), k = mod(id, 3.0); vec3 a = k < 0.5 ? vec3(0.55, 0.045, 0.035) : k < 1.5 ? vec3(0.05, 0.20, 0.13) : vec3(0.62, 0.34, 0.05); c = mix(a, vec3(0.72, 0.66, 0.55), smoothstep(-0.5, 0.5, (0.25 - abs(fract(p.x * 2.5) - 0.5)) / max(0.02, fwidth(p.x * 2.5)))); }
  else if (s == 9) { vec2 q = p.xz; n = normalize(vec3((texture(tGrain, q * 0.35 + uNow * 0.05).xy - 0.5) * 0.35 + (texture(tGrain, q * 0.9 - uNow * 0.07).yx - 0.5) * 0.30, 1.0).xzy); float l = length(q - vec2(${FOUNTAIN.x.toFixed(2)}, ${FOUNTAIN.z.toFixed(2)})), a = texture(tGrain, q * 0.30 + uNow * 0.03).x, b = texture(tGrain, q * 0.34 - uNow * 0.025 + 0.5).x, net = pow(1.0 - min(1.0, abs(a - b) * 9.0), 3.0);
    // Pale stone under green water, a net of light on it, white where the streams come down.
    c = mix(vec3(0.085, 0.165, 0.125), vec3(0.030, 0.085, 0.070), smoothstep(0.3, 0.8, texture(tGrain, q * 0.2).x)) * (p.y > 1.0 ? 1.5 : 0.62 + 0.38 * smoothstep(0.9, 2.6, l)) * (1.0 + 0.45 * net); float churn = p.y > 1.0 ? 0.0 : exp(-pow((l - 1.62) / 0.20, 2.0)); c = mix(c, vec3(0.62, 0.68, 0.66), churn * 0.5 * smoothstep(0.38, 0.80, texture(tGrain, mat2(0.8, 0.6, -0.6, 0.8) * q * 2.05 - normalize(q - vec2(${FOUNTAIN.x.toFixed(2)}, ${FOUNTAIN.z.toFixed(2)})) * uNow * 0.25).y) * 0.9); shine = 0.09; rough = 300.0; }
  else if (s == 11) { c = vec3(0.55, 0.52, 0.42); shine = 0.3; glow = vec3(0.10, 0.08, 0.04); }
  float ndl = dot(n, SUN), g = air(p.xz).a, sun = max(ndl, 0.0) * (1.0 - 0.82 * g); if (sun > 0.0) sun *= lit(p + n * 0.03);
  // Sky from above and the sunlit paving from below.
  vec3 sky = mix(vec3(0.62, 0.50, 0.36) * 0.95, vec3(0.62, 0.74, 0.92) * 1.15, 0.5 + 0.5 * n.y); if (n.z > 0.5) sky += vec3(0.22, 0.17, 0.11) * exp(-max(p.y, 0.0) * 0.22);
  if (p.z < ${(BACK - 0.1).toFixed(2)} && p.y < 4.6) sky *= 0.30;
  sky *= 1.0 - 0.25 * g; sky *= 0.45 + 0.55 * smoothstep(-0.1, 0.8, p.y);
  vec3 r = reflect(-v, n), h = normalize(SUN + v); float f = shine + (1.0 - shine) * pow(clamp(1.0 - dot(n, v), 0.0, 1.0), 5.0) * min(1.0, shine * 12.0);
  o = vec4(c * (SUNLIT * sun + sky) + f * heaven(r) * (1.0 - 0.4 * g) * (s == 3 ? 0.9 : 0.6) + SUNLIT * sun * shine * pow(max(dot(n, h), 0.0), rough) * rough * 0.06 + glow, 1.0);
  if (uFlip > 0.5) o.rgb = mix(o.rgb, vec3(0.62, 0.72, 0.84), p.z < ${(BACK + 1.4).toFixed(1)} ? 0.45 + 0.55 * smoothstep(5.0, 13.0, p.y) : 0.0);
}`

/** The paving: small cubes of limestone and basalt laid in waves. The eye never moves, so the stones are laid once and only the light and the water on them change. */
export const LAY_FRAG = (NOISE: string) => /* glsl */ `precision highp float; precision highp sampler2DShadow; in vec3 vP; layout(location = 0) out vec4 o; layout(location = 1) out vec4 o1; ${NOISE}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float ink(vec2 p) {
  // 1 where the stone is dark. Waves in the middle, a frame round them, a ring round the fountain.
  float v = p.y + 0.52 * sin(p.x * 1.366), w = fwidth(p.y) + 0.02, band = abs(fract(v / 2.3) - 0.5) * 2.3, dark = 1.0 - smoothstep(0.50 - w, 0.50 + w, band);
  float edge = min(p.y + 9.6, min(7.6 - p.y, 17.5 - abs(p.x))); float d = length(p - vec2(${FOUNTAIN.x.toFixed(2)}, ${FOUNTAIN.z.toFixed(2)})) - 4.1; edge = min(edge, d);
  dark *= smoothstep(0.0, 0.05, edge); dark = max(dark, 1.0 - smoothstep(0.0, 0.03 + w, abs(edge + 0.35) - 0.16)); dark = max(dark, 1.0 - smoothstep(0.0, 0.03 + w, abs(edge + 0.72) - 0.05)); return dark;
}
void main() {
  vec2 q = vP.xz; float px = length(fwidth(q));
  vec4 big = texture(tGrain, q * 0.055), mid = texture(tGrain, q * 0.27 + 0.4), fine = texture(tGrain, q * 1.3);
  // Cubes as the hand lays them: rows that bend, and no two alike.
  vec2 s = q / 0.105 + (mid.xy - 0.5) * 2.2; s.x += 0.5 * mod(floor(s.y), 2.0); vec2 id = floor(s), f = fract(s) - 0.5; f += (vec2(hash(id), hash(id + 7.7)) - 0.5) * 0.16; float near = 1.0 - smoothstep(0.035, 0.085, px), round_ = max(abs(f.x), abs(f.y)) + 0.18 * length(f), joint = mix(0.16, smoothstep(0.42, 0.54, round_), near), one = mix(0.5, hash(id + 3.3), near);
  float dark = ink(q);
  vec3 c = mix(vec3(0.56, 0.515, 0.435), vec3(0.135, 0.137, 0.145), dark); c *= 0.76 + 0.48 * one; c = mix(c, c * vec3(1.10, 0.96, 0.78), smoothstep(0.45, 0.7, mid.x) * 0.5); c *= 0.80 + 0.40 * big.x; c = mix(c, vec3(0.16, 0.135, 0.105), joint * 0.62);
  // Where thousands have walked it is polished, where they have not it is stained.
  c *= 1.0 - 0.34 * smoothstep(0.52, 0.72, texture(tGrain, q * 0.13 + 0.7).y);
  float low = smoothstep(0.455, 0.525, texture(tGrain, q * 0.10 + 0.21).x * 0.66 + texture(tGrain, q * 0.35).x * 0.34);
  vec2 tilt = (vec2(hash(id + 1.1), hash(id + 5.5)) - 0.5) * 0.10 * near + f * 0.22 * near + (fine.xy - 0.5) * 0.05;
  o = vec4(sqrt(c), low); o1 = vec4(tilt * 2.5 + 0.5, fine.y * 0.5 + mid.y * 0.5, mix(0.5, hash(id + 9.1), near));
}`

export const GROUND_FRAG = /* glsl */ `precision highp float; precision highp sampler2DShadow; in vec3 vP; layout(location = 0) out vec4 o; uniform vec3 uEye; uniform sampler2D tWet, tMirror, tLay, tLean; uniform vec2 uRes; uniform vec4 uField; ${LIGHT} ${SHADE}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 p = vP, v = normalize(uEye - p); vec2 q = p.xz;
  vec2 wuv = (q - uField.xy) / uField.zw; vec4 wt = texture(tWet, wuv); vec4 a0 = texelFetch(tLay, ivec2(gl_FragCoord.xy), 0), a1 = texelFetch(tLean, ivec2(gl_FragCoord.xy), 0); vec3 c = a0.rgb * a0.rgb; float low = a0.a, fall = wt.b, g = wt.a;
  // It dries from the high places first, in blotches.
  float damp = smoothstep(0.0, 0.5, wt.r - 0.30 * (a1.z * 0.85 + a1.w * 0.15) * (1.0 - wt.r)), pool = damp * low * smoothstep(0.15, 0.6, wt.g);
  c *= mix(vec3(1.0), mix(vec3(0.26, 0.27, 0.30), vec3(0.55, 0.50, 0.43), smoothstep(0.10, 0.34, c.g)), damp); c *= 1.0 - 0.25 * pool;
  vec2 tilt = (a1.xy - 0.5) / 2.5; tilt *= 1.0 - 0.93 * pool;
  // Rings where drops land.
  if (fall > 0.01) for (int k = 0; k < 3; k++) { float z = 2.6 + float(k) * 0.9; vec2 a = q * z + float(k) * 17.0, c0 = floor(a), e = fract(a) - 0.5; float h = hash(c0 + float(k)), t = uNow * (1.5 + h * 0.6) + h * 9.0, age = fract(t); vec2 at = (vec2(hash(c0 + floor(t)), hash(c0 + floor(t) + 3.0)) - 0.5) * 0.5; e -= at; float l = length(e), ring = l - age * 0.36; tilt += normalize(e + 1e-4) * sin(clamp(ring * 48.0, -3.14, 3.14)) * (1.0 - age) * 0.30 * fall * (0.35 + 0.65 * pool); }
  vec3 n = normalize(vec3(tilt.x, 1.0, tilt.y)); float ndl = max(dot(n, SUN), 0.0), sun = ndl * (1.0 - 0.82 * g) * lit(p + vec3(0.0, 0.02, 0.0));
  vec3 sky = vec3(0.60, 0.72, 0.92) * 1.12 * (1.0 - 0.28 * g); sky *= 0.55 + 0.45 * smoothstep(0.0, 5.0, q.y - ${BACK.toFixed(1)}); if (q.y < ${(BACK - 0.3).toFixed(1)}) { sky *= 0.5; sky += vec3(0.5, 0.28, 0.12) * exp(-(q.y - ${(BACK - 4).toFixed(1)}) * 0.7); }
  vec3 col = c * (SUNLIT * sun + sky);
  // The square stands on its head in the wet.
  float cosv = max(dot(n, v), 0.0), fr = 0.035 + 0.965 * pow(1.0 - cosv, 5.0); vec2 uv = gl_FragCoord.xy / uRes + tilt * vec2(0.35, 0.55) * (0.16 + 0.5 * pool); vec3 m = max((texture(tMirror, uv).rgb * 2.0 + texture(tMirror, uv + vec2(0.0, 0.007 - 0.006 * pool)).rgb + texture(tMirror, uv - vec2(0.0, 0.007 - 0.006 * pool)).rgb) / 4.0, vec3(0.0)); m = mix(vec3(dot(m, vec3(0.3, 0.6, 0.1))), m, (0.30 + 0.38 * pool) * damp) * vec3(1.06, 1.0, 0.92) * (1.0 - 0.25 * g);
  float film = damp * damp * (0.46 + 0.54 * pool); if (film > 0.0) col = mix(col, m, clamp(fr * (7.0 + 5.0 * pool) * film, 0.0, 0.88)); col = mix(col, sky * 1.25, 0.10 * min(fall, 1.0));
  vec3 h = normalize(SUN + v); float nh = max(dot(n, h), 0.0); col += SUNLIT * sun * (damp * fr * (pow(nh, 90.0) * 5.0 + pow(nh, 900.0) * 60.0 * pool) + (1.0 - damp) * 0.02 * pow(nh, 18.0));
  // The low sun catches the lean of a stone here and there, and lies on the film between them.
  vec3 dome = normalize(vec3((a1.xy - 0.5) * 2.5, 1.0).xzy); float glint = pow(max(dot(dome, h), 0.0), 70.0);
  float turn = 0.5 + 0.5 * sin(uNow * (0.5 + a1.w) + a1.w * 40.0), spark = pow(a1.w, 5.0) * (0.35 + 0.65 * turn); col += SUNLIT * sun * damp * (spark * 0.06 + 0.16 * pow(nh, 9.0) + glint * (0.12 + 4.0 * pow(a1.w, 7.0)) * (0.45 + 0.55 * turn)) * (1.0 - 0.5 * pool);
  o = vec4(col, 1.0);
}`
