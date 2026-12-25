import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { compileAhead, openRenderer } from "../three/ahead"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { smoothOut } from "../three/smooth"

/**
 * Dye House. Five long panels of dip-dyed silk hang drying in an old
 * dye-works, the low sun behind them through tall arched windows, so the
 * cloth glows with its colour and throws that colour in long pools across the
 * wet stone floor. A draught from the windows keeps them swaying. Press on a
 * panel to take hold of the cloth there and pull it: it stretches into folds
 * after your hand, and swings back when you let go. A quick sweep without
 * pressing pushes air through them.
 *
 * Each panel is a grid of particles integrated with Verlet steps and held by
 * distance constraints, its pleats kept by the skip-one ones. The light is
 * worked out rather than shadow mapped: every point looks back along the sun
 * at the windows (soft, bars and all) and through a small picture of the
 * silks taken from the sun, which holds the colour they let through. The
 * same two answers light the floor, the dusty air and the silk itself.
 */

type V = [number, number, number]

const PITCH = 2.25 // from window to window
const WALL_Z = -4.2
const L = new THREE.Vector3(-0.30, 0.47, -0.74).normalize()

const LIGHT_GLSL = /* glsl */ `
uniform sampler2D uTint; uniform mat4 uTintM;
const vec3 SUN = vec3(${L.x.toFixed(5)}, ${L.y.toFixed(5)}, ${L.z.toFixed(5)});
float gSoft = 0.0; // extra softness, for light seen as dusty air
const vec3 SUNC = vec3(1.0, 0.80, 0.54) * 5.2;
float th(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(th(i), th(i + vec2(1, 0)), f.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), f.x), f.y);
}
float tfbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * tn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 5.3; a *= 0.5; } return s; }
// How much of the light passing (x, y) on the window wall gets by the
// masonry and the glazing bars, with edges as soft as s.
float opening(vec2 q, float s) {
  float x = q.x - ${PITCH.toFixed(2)} * clamp(floor(q.x / ${PITCH.toFixed(2)} + 0.5), -3.0, 3.0);
  float ax = abs(x);
  float arch = q.y > 5.45 ? length(vec2(ax, q.y - 5.45)) - 0.75 : ax - 0.75;
  float d = max(arch, 0.75 - q.y);
  float o = smoothstep(s, -s, d);
  float bw = 0.024;
  float k = bw / (bw + s);
  float r = (q.y - 0.75) / 0.783;
  o *= 1.0 - k * smoothstep(bw + s, bw - min(s, bw), abs(ax));
  o *= 1.0 - k * smoothstep(bw + s, bw - min(s, bw), abs(ax - 0.375));
  o *= 1.0 - k * smoothstep(bw + s, bw - min(s, bw), abs(fract(r + 0.5) - 0.5) * 0.783);
  return o;
}
// Sunlight that reaches p, coloured by any silk it came through.
vec3 sunAt(vec3 p, bool tinted) {
  float k = (${WALL_Z.toFixed(2)} - p.z) / SUN.z;
  if (k < 0.0) return vec3(0.0);
  vec3 q = p + SUN * k;
  float o = opening(q.xy, 0.008 + 0.011 * k + gSoft);
  if (!tinted || o <= 0.0 || p.z < -0.3) return vec3(o);
  vec4 t = uTintM * vec4(p, 1.0);
  vec2 uv = t.xy * 0.5 + 0.5;
  // The sun is a disc, so the further the shadow falls the softer its edge:
  // a ring of taps, each already as blurred as the gap to the next.
  float w = 0.0014 + 0.0040 * max(p.z, 0.0);
  float lod = max(log2(w * 1024.0 * 0.62), 0.0);
  vec3 c = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 2.39996;
    c += textureLod(uTint, uv + vec2(cos(a), sin(a) * 1.5) * w * sqrt((float(i) + 0.5) / 12.0), lod).rgb;
  }
  return o * c / 12.0;
}
// Soft daylight from the row of windows on a surface facing n.
vec3 daylight(vec3 p, vec3 n) {
  vec3 to = vec3(clamp(p.x, -5.0, 5.0), 3.3, ${WALL_Z.toFixed(2)}) - p;
  float d2 = dot(to, to);
  float f = max(dot(n, to) / sqrt(d2) * 0.75 + 0.25, 0.0) * smoothstep(-4.3, -3.4, p.z);
  return vec3(0.80, 0.93, 1.0) * f * 7.0 / (7.0 + d2);
}
`

/** The colours each panel was dipped in: held-out top, body, hem. Linear. */
const SILK_GLSL = /* glsl */ `
uniform vec3 uTop; uniform vec3 uHem; uniform vec3 uPale; uniform float uSeed;
// Cloth takes dye by creeping: the fronts are feathered along the threads,
// and where one stood a while it left a slightly deeper margin.
vec3 dye(vec2 uv) {
  float v = 1.0 - uv.y;
  // It wicks up some threads much further than others, so no front is a line.
  float creep = (tfbm(vec2(uv.x * 3.1 + uSeed * 7.0, v * 1.6)) - 0.5) * 0.26
    + (tfbm(vec2(uv.x * 34.0 + uSeed * 3.0, v * 2.6)) - 0.5) * 0.075
    + (tn(vec2(uv.x * 190.0, v * 9.0 + uSeed)) - 0.5) * 0.020;
  float t = v + creep;
  vec3 c = mix(uPale, uTop, smoothstep(0.12, 0.34, t));
  c = mix(c, uHem, smoothstep(0.52, 0.86, t));
  float m = 0.0;
  for (int i = 0; i < 3; i++) {
    float at = i == 0 ? 0.20 : i == 1 ? 0.63 : 0.79;
    float d = t - at - 0.02 * sin(uSeed * 5.0 + float(i));
    m += (d > 0.0 ? exp(-d * 15.0) : exp(d * 48.0)) * (i == 1 ? 0.10 : 0.16);
  }
  c = pow(c, vec3(1.0 + m));
  c *= 0.90 + 0.20 * tfbm(vec2(uv.x * 9.0, v * 14.0) + uSeed);
  // Rolled hems, twice the cloth.
  float e = min(min(uv.x, 1.0 - uv.x) * 0.55, uv.y * 1.6);
  return mix(pow(c, vec3(1.28)) * 0.92, c, smoothstep(0.006, 0.010, e));
}
`

const VERT_FS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`
const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(min(c * max(l - uThreshold, 0.0) / max(l, 1e-4), vec3(60.0)), 1.0);
}
`
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.227027;
  c += texture2D(tSrc, vUv + uDir * 1.3846).rgb * 0.316216;
  c += texture2D(tSrc, vUv - uDir * 1.3846).rgb * 0.316216;
  c += texture2D(tSrc, vUv + uDir * 3.2308).rgb * 0.070270;
  c += texture2D(tSrc, vUv - uDir * 3.2308).rgb * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}
`
const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tAir;
uniform vec2 uRes; uniform float uTime; uniform float uFade; uniform vec3 uFadeCol;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  c += texture2D(tAir, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * 0.16;
  c = aces(c * 0.86);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.8, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.5));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

/** What stands outside: a bright hazy sky and the soft crowns of trees. */
const WINDOW_FRAG = /* glsl */ `
${LIGHT_GLSL}
varying vec3 vW;
void main() {
  vec3 v = normalize(vW - cameraPosition);
  vec2 q = vW.xy + v.xy / max(-v.z, 0.2) * 9.0;
  float tree = 3.4 + 2.6 * tn(vec2(q.x * 0.22 + 1.0, 1.0)) + 1.1 * tn(vec2(q.x * 0.9, 4.0)) + 0.35 * tn(q * 3.1);
  float leaf = tfbm(q * 1.25 + 3.0);
  vec3 sky = mix(vec3(2.5, 2.25, 1.75), vec3(1.55, 1.95, 2.45), smoothstep(2.0, 9.0, q.y));
  vec3 green = mix(vec3(0.16, 0.24, 0.07), vec3(1.45, 1.42, 0.78), smoothstep(0.30, 0.72, leaf));
  float in_ = smoothstep(0.5, -0.5, q.y - tree) * smoothstep(0.20, 0.36, leaf + 0.16);
  vec3 c = mix(sky, green, in_ * 0.88);
  // Old glass, a little dirty toward the bars.
  vec2 g = vec2(fract((vW.x + 0.0) / 0.375), fract((vW.y - 0.75) / 0.783));
  vec2 e = min(g, 1.0 - g);
  c *= 0.80 + 0.20 * smoothstep(0.0, 0.16, min(e.x, e.y * 2.0));
  gl_FragColor = vec4(c, 1.0);
}
`

/** Dyes: body, hem and the paler band held out of the bath. */
const DYES: [string, string, string][] = [
  ["#f0a413", "#d8431a", "#f7d98a"],
  ["#d3246e", "#5a1a86", "#f2a3c4"],
  ["#0f938c", "#0a3a74", "#9adbd0"],
  ["#2f46b4", "#151b5c", "#9db2ea"],
  ["#ef5f34", "#a8152f", "#fbc09a"],
]

const C = 28 // particles across
const R = 58 // particles down
const PANEL_W = 1.12
const PANEL_L = 3.75
const RAIL_Y = 4.75
const SPACING = 1.36
const PLEAT = 0.22
const RING_COLS = [0, 9, 18, 27]

class Cloth {
  n = C * R
  pos = new Float32Array(C * R * 3)
  prev = new Float32Array(C * R * 3)
  rest = new Float32Array(C * R * 3)
  inv = new Float32Array(C * R)
  nrm = new Float32Array(C * R * 3)
  cons: Int32Array
  len: Float32Array
  stiff: Float32Array
  share: Float32Array
  tetherPin: Int32Array
  tetherLen: Float32Array
  geo: THREE.BufferGeometry

  constructor(x0: number, z0: number, col: number) {
    for (let j = 0; j < R; j++)
      for (let i = 0; i < C; i++) {
        const k = j * C + i
        // The top is gathered over the pole in deep pleats that open downward.
        const x = x0 + (i / (C - 1) - 0.5) * PANEL_W * (0.86 + 0.14 * Math.min(1, j / 10))
        const y = RAIL_Y - (j / (R - 1)) * PANEL_L
        const u = i / (C - 1)
        const fold = Math.sin(u * Math.PI * (8 + (col % 2)) + col * 2 + 0.7 * Math.sin(u * 5 + col)) + 0.35 * Math.sin(u * Math.PI * 3 + col)
        const z = z0 + fold * (j === 0 ? 0.045 : 0.062 + 0.030 * Math.min(1, j / 20))
        this.pos.set([x, y, z], k * 3)
        this.prev.set([x, y, z], k * 3)
        this.rest.set([x, y, z0], k * 3)
        this.inv[k] = j === 0 ? 0 : 1
      }
    const c: number[] = []
    const s: number[] = []
    const add = (a: number, b: number, k: number) => {
      c.push(a, b)
      s.push(k)
    }
    for (let j = 0; j < R; j++)
      for (let i = 0; i < C; i++) {
        const k = j * C + i
        if (i + 1 < C) add(k, k + 1, 1)
        if (j + 1 < R) add(k, k + C, 1)
        if (i + 1 < C && j + 1 < R) add(k, k + C + 1, 0.6)
        if (i > 0 && j + 1 < R) add(k, k + C - 1, 0.6)
        if (i + 2 < C) add(k, k + 2, PLEAT)
        if (j + 2 < R) add(k, k + 2 * C, 0.12)
      }
    // Long-range tethers: no point may fall further from its nearest ring than the cloth allows.
    this.tetherPin = new Int32Array(this.n)
    this.tetherLen = new Float32Array(this.n)
    for (let k = 0; k < this.n; k++) {
      let best = 0
      let bd = Infinity
      for (const i of RING_COLS) {
        const d = Math.hypot(this.rest[k * 3] - this.rest[i * 3], this.rest[k * 3 + 1] - this.rest[i * 3 + 1])
        if (d < bd) {
          bd = d
          best = i
        }
      }
      this.tetherPin[k] = best
      this.tetherLen[k] = bd * 1.02 + 0.01
    }
    // Kept as places in `pos`, three numbers to a point.
    this.cons = new Int32Array(c.map((k) => k * 3))
    this.stiff = new Float32Array(s)
    this.len = new Float32Array(s.length)
    // How the correction is shared: none for a pinned end, all of it for the other.
    this.share = new Float32Array(c.map((k, i) => (this.inv[k] * s[i >> 1]) / Math.max(1, this.inv[k] + this.inv[c[i ^ 1]])))
    for (let q = 0; q < s.length; q++) {
      const a = this.cons[q * 2]
      const b = this.cons[q * 2 + 1]
      this.len[q] = Math.hypot(this.pos[a] - this.pos[b], this.pos[a + 1] - this.pos[b + 1], this.pos[a + 2] - this.pos[b + 2])
    }
    // Geometry.
    const uv = new Float32Array(C * R * 2)
    for (let j = 0; j < R; j++)
      for (let i = 0; i < C; i++) {
        const k = j * C + i
        uv[k * 2] = i / (C - 1)
        uv[k * 2 + 1] = 1 - j / (R - 1)
      }
    const idx: number[] = []
    for (let j = 0; j < R - 1; j++)
      for (let i = 0; i < C - 1; i++) {
        const k = j * C + i
        idx.push(k, k + C, k + 1, k + 1, k + C, k + C + 1)
      }
    this.geo = new THREE.BufferGeometry()
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage))
    this.geo.setAttribute("normal", new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage))
    this.geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2))
    this.geo.setIndex(idx)
    this.updateNormals()
  }

  updateNormals() {
    this.geo.computeVertexNormals()
    ;(this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }

  step(dt: number, t: number, wind: (x: number, y: number, z: number, t: number, out: Float32Array) => void, gust: { p: THREE.Vector3; v: THREE.Vector3; k: number }) {
    const p = this.pos
    const o = this.prev
    const nr = this.geo.attributes.normal.array as Float32Array
    const w = new Float32Array(3)
    const damp = 0.985
    for (let k = 0; k < this.n; k++) {
      if (this.inv[k] === 0) continue
      const a = k * 3
      const vx = (p[a] - o[a]) / dt
      const vy = (p[a + 1] - o[a + 1]) / dt
      const vz = (p[a + 2] - o[a + 2]) / dt
      wind(p[a], p[a + 1], p[a + 2], t, w)
      if (gust.k > 0) {
        const dx = p[a] - gust.p.x
        const dy = p[a + 1] - gust.p.y
        const f = gust.k * Math.exp(-(dx * dx + dy * dy) / 0.5)
        w[0] += gust.v.x * f
        w[1] += gust.v.y * f
        w[2] += gust.v.z * f
      }
      // Air pushes along the normal, in proportion to how fast it meets the cloth.
      const nx = nr[a]
      const ny = nr[a + 1]
      const nz = nr[a + 2]
      const rel = (w[0] - vx) * nx + (w[1] - vy) * ny + (w[2] - vz) * nz
      const ax = nx * rel * 7 + (w[0] - vx) * 0.25
      const ay = ny * rel * 7 + (w[1] - vy) * 0.25 - 9.8
      const az = nz * rel * 7 + (w[2] - vz) * 0.25
      const x = p[a]
      const y = p[a + 1]
      const z = p[a + 2]
      p[a] = x + (x - o[a]) * damp + ax * dt * dt
      p[a + 1] = y + (y - o[a + 1]) * damp + ay * dt * dt
      p[a + 2] = z + (z - o[a + 2]) * damp + az * dt * dt
      o[a] = x
      o[a + 1] = y
      o[a + 2] = z
    }
  }

  solve(iters: number) {
    const p = this.pos
    const cons = this.cons
    const len = this.len
    const stiff = this.stiff
    const share = this.share
    const inv = this.inv
    const m = len.length
    for (let it = 0; it < iters; it++) {
      for (let q = 0; q < m; q++) {
        const wa = share[q * 2]
        const wb = share[q * 2 + 1]
        const a = cons[q * 2]
        const b = cons[q * 2 + 1]
        const ax = p[a]
        const ay = p[a + 1]
        const az = p[a + 2]
        const bx = p[b]
        const by = p[b + 1]
        const bz = p[b + 2]
        const dx = bx - ax
        const dy = by - ay
        const dz = bz - az
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9
        // Silk barely stretches but folds freely: stretch is corrected, squash only softly.
        let diff = (d - len[q]) / d
        // The pleats are pressed in, so the skip-one ones push back too.
        if (diff < 0 && stiff[q] !== PLEAT) diff *= 0.12
        const ka = diff * wa
        const kb = diff * wb
        p[a] = ax + dx * ka
        p[a + 1] = ay + dy * ka
        p[a + 2] = az + dz * ka
        p[b] = bx - dx * kb
        p[b + 1] = by - dy * kb
        p[b + 2] = bz - dz * kb
      }
    }
    // Tethers, then the floor.
    for (let k = 0; k < this.n; k++) {
      if (inv[k] === 0) continue
      const a = k * 3
      const b = this.tetherPin[k] * 3
      const dx = p[a] - p[b]
      const dy = p[a + 1] - p[b + 1]
      const dz = p[a + 2] - p[b + 2]
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const lim = this.tetherLen[k]
      if (d > lim) {
        const s = lim / d
        p[a] = p[b] + dx * s
        p[a + 1] = p[b + 1] + dy * s
        p[a + 2] = p[b + 2] + dz * s
      }
      if (p[a + 1] < 0.01) p[a + 1] = 0.01
    }
  }
}

const POS_VERT = /* glsl */ `
varying vec3 vW; varying vec3 vN; varying vec2 vUv; varying vec3 vC; varying vec4 vM;
uniform mat4 uMirrorM;
void main() {
  vUv = uv;
  mat4 m = modelMatrix;
  #ifdef USE_INSTANCING
  m = modelMatrix * instanceMatrix;
  #endif
  vec4 w = m * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(m) * normal);
  vC = vec3(1.0);
  #ifdef USE_INSTANCING_COLOR
  vC = instanceColor;
  #endif
  vM = uMirrorM * w;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

/** Lime-washed brick, flaking. The wall the light comes through is seen from its shady side. */
const WALL_FRAG = /* glsl */ `
${LIGHT_GLSL}
varying vec3 vW; varying vec3 vN;
void main() {
  vec3 n = normalize(vN);
  vec3 g = abs(n);
  vec2 q = g.z > 0.6 ? vW.xy : g.x > 0.6 ? vW.zy : vW.xz;
  float foot = max(length(dFdx(q)), length(dFdy(q)));
  // Bricks.
  vec2 b = q / vec2(0.24, 0.08);
  b.x += 0.5 * mod(floor(b.y), 2.0);
  vec2 id = floor(b);
  vec2 f = abs(fract(b) - 0.5);
  float mortar = max(smoothstep(0.455, 0.485, f.x), smoothstep(0.38, 0.46, f.y)) * (1.0 - smoothstep(0.012, 0.04, foot));
  vec3 brick = mix(vec3(0.33, 0.145, 0.085), vec3(0.46, 0.25, 0.155), th(id));
  brick = mix(brick, vec3(0.42, 0.37, 0.31), mortar);
  // Limewash over them, layer on layer, let go where the damp rises.
  float damp = smoothstep(2.4, 0.1, vW.y + 1.2 * tfbm(q * 0.6));
  float skin = tfbm(q * 0.62 + 11.0) * 0.62 + tfbm(q * 3.1) * 0.22 + tfbm(q * 11.0) * 0.16 - damp * 0.13;
  float bare = smoothstep(0.375, 0.355, skin);
  float edge = smoothstep(0.375, 0.39, skin) * smoothstep(0.43, 0.395, skin);
  vec3 wash = mix(vec3(0.62, 0.58, 0.50), vec3(0.74, 0.71, 0.63), tfbm(q * 1.7));
  wash = mix(wash, vec3(0.40, 0.50, 0.47), smoothstep(0.52, 0.66, tfbm(q * 0.55 + 5.0)) * 0.55);
  wash *= 0.86 + 0.18 * tn(vec2(q.x * 7.0, q.y * 0.6)) + 0.012 * (1.0 - mortar);
  vec3 a = mix(wash, brick, bare) * (1.0 + 0.08 * edge) * (1.0 - 0.35 * bare * smoothstep(0.340, 0.355, skin));
  a *= mix(1.0, 0.55, damp * 0.8) * (0.93 + 0.14 * tfbm(q * 14.0));
  vec3 lit = daylight(vW, n) * 0.70;
  // Light the wet floor and the silks throw back.
  lit += vec3(1.0, 0.80, 0.60) * 0.20 * exp(-vW.y * 0.32) * (0.6 + 0.4 * max(-n.y, 0.0)) + vec3(0.115, 0.115, 0.125);
  // Deep in the openings the stone is struck by the sky and the sun itself.
  float in_ = smoothstep(${WALL_Z.toFixed(2)} - 0.02, ${WALL_Z.toFixed(2)} - 0.45, vW.z) * step(0.5, 1.0 - g.z);
  lit += in_ * vec3(1.5, 1.6, 1.7) + step(vW.z, ${WALL_Z.toFixed(2)} - 0.001) * SUNC * max(dot(n, SUN), 0.0);
  // Corners hold shade.
  lit *= 0.55 + 0.45 * smoothstep(0.0, 1.0, vW.y);
  lit += SUNC * sunAt(vW, true) * max(dot(n, SUN), 0.0) * step(${WALL_Z.toFixed(2)} + 0.01, vW.z);
  gl_FragColor = vec4(a * lit, 1.0);
}`

/** Timber, iron and copper: shaded simply, all by the same light. */
const PROP_FRAG = /* glsl */ `
${LIGHT_GLSL}
varying vec3 vW; varying vec3 vN; varying vec2 vUv; varying vec3 vC;
uniform vec3 uCol; uniform float uKind;
void main() {
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 v = normalize(cameraPosition - vW);
  vec3 a = uCol * vC;
  vec3 r = reflect(-v, n);
  float gloss = 0.0;
  if (uKind < 0.5) {
    // Old oak: grain along its length, checks, worn arrises.
    float g = tfbm(vec2(vUv.x * 9.0, vUv.y * 1.2) + vC.x * 30.0);
    float keep = 1.0 - smoothstep(0.25, 0.9, fwidth(vUv.x * 26.0));
    a *= 0.80 + 0.40 * g;
    a *= 1.0 - 0.38 * keep * smoothstep(0.58, 0.80, tn(vec2(vUv.x * 26.0 + vC.x * 90.0, vUv.y * 1.3)));
    a = mix(a, vec3(dot(a, vec3(0.4))) * vec3(1.05, 1.0, 0.92), 0.25);
  } else if (uKind < 1.5) {
    gloss = 0.35;
  } else {
    // Beaten copper gone brown, bright where hands and ladles rub it.
    // Told by place, not by angle, so nothing meets itself in a seam.
    vec2 rd = vec2(dot(vW.xz, vec2(0.80, 0.60)), dot(vW.xz, vec2(-0.60, 0.80)));
    float beat = tn(rd * 13.0 + vW.y * 15.0);
    n = normalize(n + (vec3(beat, tn(vW.yx * 15.0), tn(vW.zy * 15.0)) - 0.5) * 0.18 * (1.0 - smoothstep(0.25, 0.6, abs(n.y))));
    r = reflect(-v, n);
    float worn = smoothstep(0.35, 0.65, tfbm(rd * 5.0 + vW.y * vec2(8.0, 5.0)));
    a = mix(vec3(0.42, 0.155, 0.075), vec3(0.95, 0.47, 0.27), worn);
    a = mix(a, vec3(0.16, 0.40, 0.34), smoothstep(0.64, 0.74, tfbm(rd * 7.0 + vW.y * vec2(3.0, 9.0) + 4.0)) * 0.30);
    gloss = 0.9;
  }
  vec3 lit = daylight(vW, n) + vec3(0.12, 0.125, 0.14) + vec3(1.0, 0.8, 0.6) * 0.14 * max(-n.y, 0.0);
  vec3 sun = SUNC * sunAt(vW + n * 0.02, true);
  vec3 c = a * (lit + sun * max(dot(n, SUN), 0.0) * (uKind > 1.5 ? 0.6 : 1.0)) * (1.0 - (uKind > 1.5 ? 0.88 : 0.7) * gloss);
  // What a polished part mirrors: the windows as bright soft bars.
  if (gloss > 0.0) {
    float k = r.z < -0.05 ? (${WALL_Z.toFixed(2)} - vW.z) / r.z : -1.0;
    vec3 e = vec3(0.07, 0.07, 0.085) + vec3(0.55, 0.42, 0.30) * smoothstep(0.1, -0.7, r.y);
    if (uKind > 1.5 && r.y < -0.02) {
      // Below, the floor it stands on: bright where the sun lies on it, dark where it does not.
      vec3 at = vW - r * (vW.y / r.y);
      float on = dot(sunAt(vec3(at.x, 0.01, at.z), true), vec3(0.4));
      e = mix(vec3(0.05, 0.045, 0.04), vec3(1.5, 1.15, 0.8), clamp(on, 0.0, 1.0)) + vec3(0.12, 0.13, 0.15) * smoothstep(-0.8, 0.0, r.y);
    }
    if (k > 0.0) e += vec3(1.9, 1.95, 2.0) * opening((vW + r * k).xy, 0.12) * (uKind > 1.5 ? 1.5 : 1.0);
    // The far side of the hall has its own tall windows; they stand in the curve of a vat as streaks.
    if (uKind > 1.5) {
      float up = smoothstep(-0.10, 0.05, r.y) * smoothstep(0.62, 0.45, r.y);
      e += vec3(1.75, 1.6, 1.4) * up * (smoothstep(0.075, 0.045, abs(r.x + 0.46)) + 0.55 * smoothstep(0.06, 0.03, abs(r.x + 0.24)) + 0.4 * smoothstep(0.05, 0.02, abs(r.x - 0.62))) * step(0.0, r.z);
      // Down its foot, inside it and over the turned rim there is only the floor and itself to see.
      float rim = smoothstep(0.3, 0.7, abs(n.y));
      e = mix(e, vec3(0.42, 0.38, 0.34), max(rim, gl_FrontFacing ? 0.0 : 0.85));
      e *= 0.25 + 0.75 * smoothstep(0.02, 0.45, vW.y);
    }
    c += e * a * gloss + min(sun * pow(max(dot(r, SUN), 0.0), 60.0) * 2.0, vec3(1.2)) * a * gloss;
  }
  if (uKind > 1.5) c *= 0.30 + 0.70 * smoothstep(0.0, 0.16, vW.y);
  gl_FragColor = vec4(c, 1.0);
}`

/** Wet flagstones: worn, stained under the silks, puddled in the low places. */
const FLOOR_FRAG = /* glsl */ `
${LIGHT_GLSL}
uniform sampler2D uMirror; uniform vec3 uStain[5]; uniform float uTime; uniform vec2 uDrip[5];
varying vec3 vW; varying vec4 vM;
void main() {
  vec2 q = vW.xz;
  vec3 V = normalize(cameraPosition - vW);
  float foot = max(length(dFdx(q)), length(dFdy(q)));
  // Flags in courses, no two the same length.
  vec2 w = q + (vec2(tn(q * 1.9), tn(q * 1.9 + 7.0)) - 0.5) * 0.035;
  float row = floor(w.y / 0.92);
  float len = 1.15 + 0.5 * th(vec2(row, 3.0));
  float x = w.x / len + th(vec2(row, 9.0));
  vec2 id = vec2(floor(x), row);
  vec2 e = vec2(min(fract(x), 1.0 - fract(x)) * len, min(fract(w.y / 0.92), 1.0 - fract(w.y / 0.92)) * 0.92);
  float gap = min(e.x, e.y);
  float joint = smoothstep(0.012 + foot, 0.004, gap);
  float relief = tfbm(q * 2.3) * 0.6 + tfbm(q * 9.0) * 0.4;
  float low = tfbm(q * 0.42 + 2.0) + 0.10 * (th(id) - 0.5) + 0.16 * (relief - 0.5) + 0.05 * joint;
  float pool = smoothstep(0.455, 0.545, low + 0.05 * smoothstep(-0.8, 1.6, vW.z));
  float wet = smoothstep(0.30, 0.52, low);
  vec3 a = mix(vec3(0.30, 0.275, 0.24), vec3(0.42, 0.40, 0.355), th(id + 4.0)) * (0.62 + 0.70 * relief);
  a = mix(a, vec3(0.075, 0.068, 0.06), joint * 0.85);
  // Years of drips, a little of every colour.
  for (int i = 0; i < 5; i++) {
    vec2 o = q - uDrip[i];
    float r = length(o * vec2(1.0, 0.75)) + 0.45 * (tfbm(q * 3.0 + float(i)) - 0.5);
    float k = smoothstep(0.72, 0.15, r) * 0.55 + smoothstep(0.52, 0.49, r) * smoothstep(0.40, 0.49, r) * 0.25;
    a = mix(a, a * uStain[i] * 2.6 + uStain[i] * 0.03, clamp(k, 0.0, 1.0));
  }
  a *= mix(0.80, 0.36, wet) * mix(1.0, 0.62, pool);
  // The surface: rough stone where dry, a film that follows it where wet,
  // flat water in the puddles with a shiver from the drips.
  float hx = tfbm((q + vec2(0.012, 0.0)) * 9.0) - tfbm((q - vec2(0.012, 0.0)) * 9.0);
  float hz = tfbm((q + vec2(0.0, 0.012)) * 9.0) - tfbm((q - vec2(0.0, 0.012)) * 9.0);
  vec2 slope = vec2(hx, hz) * mix(1.2, 0.16, wet) * (1.0 - pool);
  slope += pool * 0.011 * (vec2(tfbm(q * vec2(5.0, 8.0) + vec2(uTime * 0.35, 0.0)), tfbm(q * vec2(5.0, 8.0) + vec2(9.0, uTime * 0.30))) - 0.47) * 2.0;
  slope += pool * 0.0035 * vec2(sin(q.x * 31.0 + uTime * 2.1 + 3.0 * tn(q * 5.0)), cos(q.y * 37.0 - uTime * 1.7));
  slope += (vec2(0.0, 1.0) * 0.4) * smoothstep(0.05, 0.0, gap) * (e.y < e.x ? sign(fract(w.y / 0.92) - 0.5) : 0.0) * (1.0 - pool) * 0.4;
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  vec3 light = SUNC * sunAt(vW, true) * max(dot(n, SUN), 0.0) * 1.05 + daylight(vW, n) * 0.9 + vec3(0.07, 0.075, 0.09);
  // And under the round of each vat.
  float under = 1.0;
  under *= 1.0 - 0.85 * smoothstep(0.95, 0.42, length(q - vec2(-4.75, -1.9)));
  under *= 1.0 - 0.85 * smoothstep(0.86, 0.38, length(q - vec2(-6.3, -2.6)));
  under *= 1.0 - 0.85 * smoothstep(0.90, 0.40, length(q - vec2(5.0, -2.3)));
  under *= 1.0 - 0.85 * smoothstep(0.99, 0.44, length(q - vec2(6.35, -1.2)));
  light *= under;
  // Shade gathers along the foot of the wall.
  light *= 0.5 + 0.5 * smoothstep(-4.3, -3.0, vW.z);
  vec3 c = a * light;
  // Mirrored room, dragged long by the roughness.
  vec2 m = vM.xy / vM.w;
  float rough = mix(0.050, 0.0040, pool) * mix(1.6, 1.0, wet);
  vec2 off = slope * vec2(0.16, 0.34);
  vec3 mir = vec3(0.0);
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  for (int i = 0; i < 10; i++) {
    float k = (float(i) + 0.5 + j) / 10.0 - 0.5;
    mir += texture2D(uMirror, clamp(m + off + rough * vec2(k * 0.5 * (mod(float(i), 2.0) * 2.0 - 1.0), k * 2.6), 0.001, 0.999)).rgb;
  }
  mir /= 10.0;
  float f = pow(1.0 - max(dot(n, V), 0.0), 5.0);
  float shine = mix(mix(0.012, 0.09, wet) + 0.25 * f * mix(0.35, 1.0, wet), 0.30 + 0.70 * f, pool);
  c = c * (1.0 - shine) + mir * shine * 1.15;
  // The sun's own glare off the film.
  vec3 R = reflect(-V, n);
  c += SUNC * sunAt(vW, true) * pow(max(dot(R, SUN), 0.0), 90.0) * wet * 1.4;
  gl_FragColor = vec4(c, 1.0);
}`

/** Silk: light comes through it from the sun and the windows, and slides over it in front. */
const SILK_FRAG = /* glsl */ `
${LIGHT_GLSL}
${SILK_GLSL}
varying vec3 vW; varying vec3 vN; varying vec2 vUv;
void main() {
  vec3 V = normalize(cameraPosition - vW);
  vec3 n0 = normalize(vN);
  if (dot(n0, V) < 0.0) n0 = -n0;
  // Small creases running down the cloth, from the wringing.
  vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), n0));
  vec2 k = vec2(vUv.x * 24.0 + 2.2 * tn(vec2(vUv.y * 5.0, uSeed)), vUv.y * 7.0 + uSeed * 9.0);
  float d1 = tn(k + vec2(0.12, 0.0)) - tn(k - vec2(0.12, 0.0));
  float d2 = tn(k * vec2(2.4, 3.0) + vec2(0.15, 0.0)) - tn(k * vec2(2.4, 3.0) - vec2(0.15, 0.0));
  float d3 = tn(vec2(k.x * 0.35, k.y * 5.0) + vec2(0.0, 0.12)) - tn(vec2(k.x * 0.35, k.y * 5.0) - vec2(0.0, 0.12));
  vec3 n = normalize(n0 + T * (d1 * 0.32 + d2 * 0.20) + vec3(0.0, d3 * 0.16, 0.0));
  float nv = max(dot(n, V), 0.0);
  vec3 c = dye(vUv);
  // Seen edge on there is more cloth to come through, so folds run deeper.
  float thick = 0.62 + 0.42 / max(nv, 0.22);
  vec3 let_ = pow(c, vec3(thick));
  float sunBack = max(dot(-n, SUN), 0.0);
  vec3 sun = sunAt(vW, false);
  vec3 col = let_ * SUNC * sun * (0.10 + 0.90 * sunBack) * 0.62;
  // The bright windows themselves, blurred by the weave.
  vec3 to = normalize(-V + n * 0.10);
  vec3 q = vW + to * ((${WALL_Z.toFixed(2)} - vW.z) / min(to.z, -0.05));
  float glow = opening(q.xy, 0.16);
  col += let_ * vec3(1.55, 1.65, 1.62) * (glow * 0.46 + 0.10);
  // In front: the room's soft light, and silk's own long highlight.
  vec3 key = normalize(vec3(-0.55, 0.35, 0.75));
  vec3 H = normalize(key + V);
  float th_ = dot(n, H);
  col += c * vec3(1.0, 0.93, 0.85) * (0.10 + 0.22 * max(dot(n, key), 0.0));
  float sheen = pow(1.0 - nv, 3.5);
  col += mix(vec3(1.0), c, 0.35) * (pow(max(th_, 0.0), 9.0) * 0.07 + sheen * (0.04 + 0.08 * glow));
  // Raw silk: a thicker thread here and there, both ways of the weave.
  vec2 fuv = fwidth(vUv);
  float slubW = (tn(vec2(vUv.x * 230.0, vUv.y * 5.0)) - 0.5) * (1.0 - smoothstep(0.35, 1.0, fuv.x * 230.0));
  float slubH = (tn(vec2(vUv.x * 3.0, vUv.y * 620.0)) - 0.5) * (1.0 - smoothstep(0.35, 1.0, fuv.y * 620.0));
  col *= 1.0 + 0.34 * slubW + 0.42 * slubH;
  col *= 0.93 + 0.14 * tfbm(vUv * vec2(26.0, 90.0));
  // Threads, while they are wide enough to see.
  vec2 wv = vUv * vec2(520.0, 1700.0);
  float seen = 1.0 - smoothstep(0.25, 0.6, max(fwidth(wv.x), fwidth(wv.y)));
  col *= 1.0 + seen * 0.10 * (sin(wv.x * 6.2832) * sin(wv.y * 6.2832));
  // Alpha marks the cloth, for the lit air behind it.
  gl_FragColor = vec4(col, 0.0);
}`

const TINT_FRAG = /* glsl */ `
float th(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(th(i), th(i + vec2(1, 0)), f.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), f.x), f.y); }
float tfbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * tn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 5.3; a *= 0.5; } return s; }
${SILK_GLSL}
varying vec3 vN; varying vec2 vUv;
void main() {
  float s = abs(dot(normalize(vN), vec3(${L.x.toFixed(5)}, ${L.y.toFixed(5)}, ${L.z.toFixed(5)})));
  gl_FragColor = vec4(pow(dye(vUv), vec3(0.55 + 0.40 / max(s, 0.25))) * 0.92, 1.0);
}`

/** Dust in the sun: walks each sight line through the hall, asking at every step what light is there. */
const AIR_FRAG = /* glsl */ `
${LIGHT_GLSL}
uniform sampler2D tScene; uniform mat4 uInv; uniform vec3 uCam; uniform float uTime;
varying vec2 vUv;
void main() {
  vec4 h = uInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 d = normalize(h.xyz / h.w - uCam);
  float far = d.z < 0.0 ? (${WALL_Z.toFixed(2)} - uCam.z) / d.z : 20.0;
  if (d.y < 0.0) far = min(far, -uCam.y / d.y);
  // Behind a silk there is nothing to see of it.
  float open_ = texture2D(tScene, vUv).a;
  float at0 = d.z < 0.0 ? -uCam.z / d.z : 20.0;
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  gSoft = 0.14;
  vec3 sum = vec3(0.0);
  const float N = 26.0;
  float dt = (far - 1.5) / N;
  for (float i = 0.0; i < N; i++) {
    float t = 1.5 + (i + j) * dt;
    vec3 p = uCam + d * t;
    float dust = 0.55 + 0.9 * tn(p.xy * 1.1 + vec2(uTime * 0.04, -uTime * 0.05) + p.z * 0.7);
    sum += (sunAt(p, true) + 0.07) * dust * (t > at0 ? open_ : 1.0);
  }
  float mu = dot(d, SUN);
  gl_FragColor = vec4(SUNC * sum * dt * 0.0030 * (0.6 + 1.6 * pow(max(mu, 0.0), 3.0)), 1.0);
}`

export default async function create(canvas: HTMLCanvasElement): Promise<ThreeScene> {
  await breathe()
  const renderer = openRenderer(canvas)
  await breathe()
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0.05, 0.05, 0.055)
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 80)

  // The silks as the sun sees them: white where nothing hangs.
  const tint = new THREE.WebGLRenderTarget(1024, 640, { type: THREE.UnsignedByteType, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  const sunCam = new THREE.OrthographicCamera(-4.6, 4.6, 3.0, -3.0, 0.1, 40)
  sunCam.position.copy(L).multiplyScalar(16).add(new THREE.Vector3(0, 2.8, 0))
  sunCam.lookAt(0, 2.8, 0)
  sunCam.updateMatrixWorld()
  const mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true })
  const light = {
    uTint: { value: tint.texture },
    uTintM: { value: new THREE.Matrix4().multiplyMatrices(sunCam.projectionMatrix, sunCam.matrixWorldInverse) },
    uMirrorM: { value: new THREE.Matrix4() },
    uTime: { value: 0 },
  }
  const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform> = {}, side: THREE.Side = THREE.FrontSide) =>
    new THREE.ShaderMaterial({ vertexShader: POS_VERT, fragmentShader, uniforms: { ...light, ...uniforms }, side })

  // ---- The hall: wet flags, limewashed brick, a row of arched windows.
  const lin = (c: string) => new THREE.Color(c)
  const floorMat = mat(FLOOR_FRAG, {
    uMirror: { value: mirror.texture },
    uStain: { value: DYES.map(([top]) => lin(top)) },
    uDrip: { value: DYES.map((_, i) => new THREE.Vector2((i - 2) * SPACING + 0.1 * Math.sin(i * 7), 0.1 * Math.cos(i * 5))) },
  })
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 30), floorMat)
  floor.rotation.x = -Math.PI / 2
  scene.add(floor)

  const wallMat = mat(WALL_FRAG, {}, THREE.DoubleSide)
  await breathe()
  {
    const wall = new THREE.Shape()
    wall.moveTo(-9, 0)
    wall.lineTo(9, 0)
    wall.lineTo(9, 9)
    wall.lineTo(-9, 9)
    wall.closePath()
    for (let i = -3; i <= 3; i++) {
      const x = i * PITCH
      const h = new THREE.Path()
      h.moveTo(x - 0.75, 0.75)
      h.lineTo(x + 0.75, 0.75)
      h.lineTo(x + 0.75, 5.45)
      h.absarc(x, 5.45, 0.75, 0, Math.PI, false)
      h.closePath()
      wall.holes.push(h)
    }
    const g = new THREE.ExtrudeGeometry(wall, { depth: 0.5, bevelEnabled: false, curveSegments: 24 })
    const m = new THREE.Mesh(g, wallMat)
    m.position.z = WALL_Z - 0.5
    scene.add(m)
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(22, 9), wallMat)
      side.position.set(s * 8.2, 4.5, WALL_Z + 11)
      side.rotation.y = (-s * Math.PI) / 2
      scene.add(side)
    }
  }
  await breathe()
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(18, 7), mat(WINDOW_FRAG))
  glass.position.set(0, 3.5, WALL_Z - 0.42)
  scene.add(glass)

  // ---- Iron and timber.
  const box = new THREE.BoxGeometry(1, 1, 1)
  const M = new THREE.Matrix4()
  const Q = new THREE.Quaternion()
  const instanced = (geo: THREE.BufferGeometry, material: THREE.Material, list: { p: V; s: V; r?: V; c?: number }[]) => {
    const im = new THREE.InstancedMesh(geo, material, list.length)
    list.forEach(({ p, s: sc, r = [0, 0, 0], c = 1 }, i) => {
      im.setMatrixAt(i, M.compose(new THREE.Vector3(...p), Q.setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...sc)))
      im.setColorAt(i, new THREE.Color(c, c, c))
    })
    scene.add(im)
    return im
  }
  const iron = mat(PROP_FRAG, { uCol: { value: new THREE.Color(0.055, 0.058, 0.062) }, uKind: { value: 1 } })
  const oak = mat(PROP_FRAG, { uCol: { value: new THREE.Color(0.30, 0.185, 0.105) }, uKind: { value: 0 } })
  const copper = mat(PROP_FRAG, { uCol: { value: new THREE.Color(1, 1, 1) }, uKind: { value: 2 } }, THREE.DoubleSide)
  {
    const bars: { p: V; s: V }[] = []
    for (let i = -3; i <= 3; i++) {
      for (const o of [-0.375, 0, 0.375]) {
        const top = 5.45 + Math.sqrt(0.5625 - o * o)
        bars.push({ p: [i * PITCH + o, (0.75 + top) / 2, WALL_Z - 0.3], s: [o ? 0.026 : 0.05, top - 0.75, 0.05] })
      }
      for (let r = 1; r < 7; r++) bars.push({ p: [i * PITCH, 0.75 + r * 0.783, WALL_Z - 0.3], s: [1.5, 0.026, 0.05] })
    }
    instanced(box, iron, bars)
  }
  const poleLen = SPACING * 4 + PANEL_W + 0.9
  {
    // The drying frame: two oak posts with braces, and the pole across them.
    // Overhead, the tie beams of the roof.
    const w = poleLen / 2 - 0.05
    const list: { p: V; s: V; r?: V; c?: number }[] = []
    for (const s of [-1, 1]) {
      list.push({ p: [s * w, 2.5, -0.02], s: [0.13, 5.0, 0.13], c: 0.85 + s * 0.1 })
      list.push({ p: [s * w, 0.05, 0], s: [0.18, 0.1, 1.5], c: 0.8 })
      for (const z of [-1, 1]) list.push({ p: [s * w, 0.42, z * 0.36], s: [0.08, 0.95, 0.08], r: [-z * 0.72, 0, 0], c: 0.95 })
    }
    for (let i = -3; i <= 3; i++) list.push({ p: [i * PITCH + PITCH / 2, 7.1, 0.5], s: [0.26, 0.34, 14], c: 0.7 + 0.1 * (i & 1) })
    // Each beam sits on a stone corbel let into the wall.
    for (let i = -3; i <= 3; i++) for (const [y, w, d] of [[6.86, 0.40, 0.44], [6.72, 0.32, 0.28]]) list.push({ p: [i * PITCH + PITCH / 2, y, WALL_Z + d / 2 - 0.02], s: [w, 0.14, d], c: 0.55 })
    // And behind the piers, at the level of the sills, something dark to close the joint in the wall.
    for (let i = -4; i <= 3; i++) list.push({ p: [i * PITCH + PITCH / 2, 0.75, WALL_Z - 0.1], s: [PITCH - 1.56, 0.3, 0.12], c: 0.12 })
    list.push({ p: [0, 7.38, 0.6], s: [18, 0.24, 0.22], c: 0.75 })
    for (let i = 0; i < 44; i++) list.push({ p: [-8.4 + i * 0.39, 8.9, 1.5], s: [0.38, 0.05, 13], c: 0.42 + 0.22 * Math.abs(Math.sin(i * 12.9898)) })
    instanced(box, oak, list)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, poleLen + 0.3, 20), oak)
    pole.rotation.z = Math.PI / 2
    pole.position.set(0, RAIL_Y + 0.045, 0)
    scene.add(pole)
  }
  await breathe()
  {
    // Vats along the wall, each with a dye standing in it.
    const prof = [[0.0, 0.0], [0.44, 0.0], [0.52, 0.06], [0.60, 0.35], [0.62, 0.66], [0.66, 0.70], [0.67, 0.735], [0.64, 0.75], [0.60, 0.72], [0.585, 0.40]].map(([x, y]) => new THREE.Vector2(x, y))
    const vat = new THREE.LatheGeometry(prof, 72)
    const spots: [number, number, number, string][] = [
      [-4.75, -1.9, 1.05, "#0a3a74"],
      [-6.3, -2.6, 0.95, "#b81f55"],
      [5.0, -2.3, 1.0, "#d8821a"],
      [6.35, -1.2, 1.1, "#0d6f6a"],
    ]
    instanced(vat, copper, spots.map(([x, z, k]) => ({ p: [x, 0, z] as V, s: [k, k, k] as V })))
    const dish = new THREE.CircleGeometry(0.6, 48)
    dish.rotateX(-Math.PI / 2)
    for (const [x, z, k, c] of spots) {
      const m = new THREE.Mesh(dish, mat(PROP_FRAG, { uCol: { value: lin(c) }, uKind: { value: 1 } }))
      m.position.set(x, 0.66 * k, z)
      m.scale.setScalar(k)
      scene.add(m)
    }
  }
  const ringGeo = new THREE.TorusGeometry(0.052, 0.006, 8, 24)
  const rings = new THREE.InstancedMesh(ringGeo, iron, 5 * RING_COLS.length)
  scene.add(rings)

  // ---- The silks.
  const silkU = (i: number) => {
    const [top, hem, pale] = DYES[i]
    return { uTop: { value: lin(top) }, uHem: { value: lin(hem) }, uPale: { value: lin(pale) }, uSeed: { value: i * 1.37 + 0.4 } }
  }
  const sunScene = new THREE.Scene()
  sunScene.background = new THREE.Color(1, 1, 1)
  const cloths: Cloth[] = []
  const silks: THREE.Mesh[] = []
  await breathe()
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * SPACING
    const z = (i % 2 === 0 ? 0.08 : -0.08) + (i === 2 ? 0.05 : 0)
    const c = new Cloth(x, z, i)
    cloths.push(c)
    const u = silkU(i)
    const m = new THREE.Mesh(c.geo, mat(SILK_FRAG, u, THREE.DoubleSide))
    const seen = new THREE.Mesh(c.geo, mat(TINT_FRAG, u, THREE.DoubleSide))
    seen.frustumCulled = false
    sunScene.add(seen)
    m.frustumCulled = false
    silks.push(m)
    scene.add(m)
  }
  await breathe()
  {
    const m4 = new THREE.Matrix4()
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2)
    let k = 0
    cloths.forEach((c) => {
      for (const i of RING_COLS) {
        m4.compose(new THREE.Vector3(c.rest[i * 3], RAIL_Y + 0.03, 0), q, new THREE.Vector3(1, 1, 1))
        rings.setMatrixAt(k++, m4)
      }
    })
    rings.instanceMatrix.needsUpdate = true
  }

  // A draught from the windows: a steady push toward the room with slow gusts
  // that roll along the row, and small eddies so no two panels move alike.
  const wind = (x: number, y: number, _z: number, t: number, out: Float32Array) => {
    const g = 0.55 + 0.45 * Math.sin(t * 0.37 - x * 0.35) * Math.sin(t * 0.13 + 1.7) + 0.25 * Math.sin(t * 1.1 - x * 0.9 + y * 0.4)
    out[0] = 0.1 * Math.sin(t * 0.29 + y * 0.6 + x)
    out[1] = 0.05 * Math.sin(t * 0.5 + x * 2.0)
    out[2] = (0.22 + 0.5 * Math.max(0, g)) * windK
  }
  let windK = 1

  // ---- Post.
  const out = smoothOut(renderer)
  const hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true })
  const bloomA = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const bloomB = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const airA = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const airB = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const fsQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  fsQuad.frustumCulled = false
  const fsScene = new THREE.Scene()
  fsScene.add(fsQuad)
  const pass = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
    fsQuad.material = mat
    renderer.setRenderTarget(rt)
    renderer.render(fsScene, fsCam)
  }
  const fsMat = (frag: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({ vertexShader: VERT_FS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false })
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.9 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const airMat = fsMat(AIR_FRAG, { ...light, tScene: { value: hdr.texture }, uInv: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: hdr.texture },
    tBloom: { value: bloomA.texture },
    tAir: { value: airA.texture },
    uRes: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(0.10, 0.10, 0.11) },
  })

  // ---- State.
  let size: [number, number] = [0, 0]
  let shown = 0
  let wasPressed = false
  let grab: { c: Cloth; k: number; plane: THREE.Plane } | null = null
  const ray = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const hit = new THREE.Vector3()
  const target = new THREE.Vector3()
  const lastHand = new THREE.Vector3()
  let handInit = false
  const gust = { p: new THREE.Vector3(), v: new THREE.Vector3(), k: 0 }
  const sway = new THREE.Vector2()
  const camLook = new THREE.Vector3()
  const rowPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
  let simT = 0
  const mirrorCam = new THREE.PerspectiveCamera()

  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    out.resize(w, h)
    const s = Math.min(1, Math.sqrt(2.0e6 / (w * h)))
    const sw = Math.max(4, Math.round(w * s))
    const sh = Math.max(4, Math.round(h * s))
    hdr.setSize(sw, sh)
    bloomA.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    bloomB.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    airA.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    airB.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    mirror.setSize(Math.max(2, sw >> 1), Math.max(2, sh >> 1))
    finalMat.uniforms.uRes.value.set(w, h)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    camera.aspect = w / h
    // Wide screens see the whole row; tall ones the middle three, floor to roof.
    camera.fov = camera.aspect >= 1 ? 42 : 55
    camera.updateProjectionMatrix()
  }

  /** One frame of cloth, a panel at a time so that settling it can be spread out. */
  function* panels(dt: number, sub: number) {
    const h = dt / sub
    for (let s = 0; s < sub; s++) {
      simT += h
      for (const c of cloths) c.step(h, simT, wind, gust)
      if (grab) {
        const a = grab.k * 3
        const p = grab.c.pos
        // The held point follows the hand; its neighbours follow through the cloth.
        p[a] += (target.x - p[a]) * 0.5
        p[a + 1] += (target.y - p[a + 1]) * 0.5
        p[a + 2] += (target.z - p[a + 2]) * 0.5
      }
      for (const c of cloths) {
        c.solve(7)
        yield
      }
    }
    for (const c of cloths) c.updateNormals()
  }
  function simulate(dt: number) {
    for (const _ of panels(dt, 2));
  }

  await breathe()
  // Let the cloth settle into the draught before the first frame.
  // One pass a step instead of two: near enough, for half the wait.
  for (let i = 0; i < 90; i++) for (const _ of panels(1 / 60, 1)) await breathe()

  return {
    async prepare(w, h) {
      resize(w, h)
      await compileAhead(renderer, [
        [sunScene, sunCam, tint],
        [scene, camera, hdr],
        [airMat, fsCam, airA],
        [brightMat, fsCam, bloomA],
        [blurMat, fsCam, bloomB],
        [finalMat, fsCam, out.target],
        out.pass,
      ])
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 30)
      windK = inputs.controls.draught ?? 1
      const pressed = inputs.pressed ?? false
      const live = (inputs.pointer ?? 0) > 0.05 || pressed

      // Camera: standing in the hall, leaning a little with the hand.
      const sx = live ? (inputs.mouse[0] - 0.5) * 2 : Math.sin(t * 0.07) * 0.3
      const sy = live ? (inputs.mouse[1] - 0.5) * 2 : 0
      sway.x += (sx - sway.x) * (1 - Math.exp(-dt * 1.2))
      sway.y += (sy - sway.y) * (1 - Math.exp(-dt * 1.2))
      const tall = camera.aspect < 1
      // Standing off to the right, looking along the row so the silks overlap in depth.
      const dist = tall ? 7.9 : 8.9
      const yaw = (tall ? 0.2 : 0.24) + sway.x * 0.06
      camera.position.set(Math.sin(yaw) * dist, 2.05 - sway.y * 0.15, Math.cos(yaw) * dist)
      camLook.set(sway.x * 0.1 - (tall ? 0.1 : 0), tall ? 2.12 : 1.96, -0.3)
      camera.lookAt(camLook)
      camera.updateMatrixWorld()

      ndc.set(inputs.mouse[0] * 2 - 1, 1 - inputs.mouse[1] * 2)
      ray.setFromCamera(ndc, camera)

      // Press: take hold of the cloth under the hand.
      if (pressed && !wasPressed) {
        for (const m of silks) m.geometry.computeBoundingSphere()
        const hits = ray.intersectObjects(silks, false)
        if (hits.length && hits[0].face) {
          const mi = silks.indexOf(hits[0].object as THREE.Mesh)
          const c = cloths[mi]
          const f = hits[0].face
          let best = f.a
          let bd = Infinity
          for (const k of [f.a, f.b, f.c]) {
            const d = hit.set(c.pos[k * 3], c.pos[k * 3 + 1], c.pos[k * 3 + 2]).distanceToSquared(hits[0].point)
            if (d < bd) {
              bd = d
              best = k
            }
          }
          if (c.inv[best] > 0) {
            const n = camera.getWorldDirection(new THREE.Vector3()).negate()
            grab = { c, k: best, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, hits[0].point) }
            c.inv[best] = 0
          }
        }
      }
      if (!pressed && grab) {
        grab.c.inv[grab.k] = 1
        grab = null
      }
      wasPressed = pressed
      if (grab && ray.ray.intersectPlane(grab.plane, hit)) target.copy(hit)

      // A sweep of the hand moves the air where it passes.
      if (ray.ray.intersectPlane(rowPlane, hit)) {
        if (!handInit) {
          lastHand.copy(hit)
          handInit = true
        }
        gust.v.subVectors(hit, lastHand).divideScalar(dt).clampLength(0, 6)
        gust.v.z += gust.v.length() * 0.7
        gust.p.copy(hit)
        lastHand.copy(hit)
        gust.k = live && !grab ? 0.75 : 0
      }

      simulate(dt)

      light.uTime.value = t
      // The silks as the sun sees them.
      renderer.setRenderTarget(tint)
      renderer.render(sunScene, sunCam)
      // The room upside down in the wet floor.
      mirrorCam.position.set(camera.position.x, -camera.position.y, camera.position.z)
      mirrorCam.up.set(0, -1, 0)
      mirrorCam.lookAt(camLook.x, -camLook.y, camLook.z)
      mirrorCam.projectionMatrix.copy(camera.projectionMatrix)
      mirrorCam.updateMatrixWorld()
      light.uMirrorM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse)
      floor.visible = false
      renderer.setRenderTarget(mirror)
      renderer.render(scene, mirrorCam)
      floor.visible = true
      renderer.setRenderTarget(hdr)
      renderer.render(scene, camera)
      // The lit air, at a quarter of the size, then smoothed.
      airMat.uniforms.uInv.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
      airMat.uniforms.uCam.value.copy(camera.position)
      pass(airMat, airA)
      blurMat.uniforms.tSrc.value = airA.texture
      blurMat.uniforms.uDir.value.set(1 / airA.width, 0)
      pass(blurMat, airB)
      blurMat.uniforms.tSrc.value = airB.texture
      blurMat.uniforms.uDir.value.set(0, 1 / airA.height)
      pass(blurMat, airA)
      pass(brightMat, bloomA)
      blurMat.uniforms.tSrc.value = bloomA.texture
      blurMat.uniforms.uDir.value.set(1 / bloomA.width, 0)
      pass(blurMat, bloomB)
      blurMat.uniforms.tSrc.value = bloomB.texture
      blurMat.uniforms.uDir.value.set(0, 1 / bloomA.height)
      pass(blurMat, bloomA)
      shown += dt
      finalMat.uniforms.uFade.value = THREE.MathUtils.smoothstep(shown, 0.02, 0.6)
      finalMat.uniforms.uTime.value = t
      pass(finalMat, out.target)
      out.draw()
    },
    dispose() {
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
        else mat?.dispose()
      })
      sunScene.traverse((o) => ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose())
      for (const rt of [hdr, bloomA, bloomB, airA, airB, mirror, tint]) rt.dispose()
      for (const mm of [brightMat, blurMat, airMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      out.dispose()
      renderer.dispose()
    },
  }
}
