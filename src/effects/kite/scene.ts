import * as THREE from "three"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { LINE, autopilot, fly, newFlight } from "./flight"

/**
 * Sea Breeze. A stunt kite on a long beach on a bright, windy afternoon: two
 * ribbon tails streaming behind it, the lines bowing back to your hands, the
 * sea glittering under a low sun, cumulus over the horizon and marram grass
 * on the dunes. Left alone, the flyer loops it round a figure of eight.
 * Press to take the lines: drag right or left to pull that line and turn
 * the kite, hold to power it up through the middle of the window, let go and
 * it climbs to the top and hovers.
 *
 * The kite is a point on a sphere round your hands with a heading across it
 * (see flight.ts). Tails are verlet ribbons dragged toward the moving air,
 * so they write the kite's path into the sky.
 */

const SKY_GLSL = /* glsl */ `
uniform vec3 uSunW;
uniform float uTime;
float kh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float kn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(kh(i), kh(i + vec2(1, 0)), f.x), mix(kh(i + vec2(0, 1)), kh(i + vec2(1, 1)), f.x), f.y); }
float kfbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * kn(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
vec3 sunCol() { return vec3(1.0, 0.9, 0.74); }
vec3 skyBase(vec3 d) {
  float y = max(d.y, 0.0);
  vec3 zen = vec3(0.05, 0.18, 0.58);
  vec3 hor = vec3(0.46, 0.6, 0.8);
  vec3 c = mix(zen, hor, pow(1.0 - y, 5.0));
  float mu = max(dot(d, uSunW), 0.0);
  c += sunCol() * (pow(mu, 6.0) * 0.35 + pow(mu, 60.0) * 0.6);
  return c * 1.0;
}
// Cumulus on a flat layer, lit from the sun side.
vec4 clouds(vec3 d) {
  if (d.y < 0.012) return vec4(0.0);
  vec2 p = d.xz / (d.y + 0.06) * 0.55 + vec2(uTime * 0.012, uTime * 0.02);
  float base = kfbm(p * 1.3);
  float cov = smoothstep(0.6, 0.8, base + 0.12 * kfbm(p * 5.0));
  float lit = kfbm(p * 1.3 + uSunW.xz * 0.12);
  float shade = clamp(0.55 + (base - lit) * 3.0, 0.25, 1.0);
  vec3 col = mix(vec3(0.46, 0.52, 0.62), vec3(1.05, 1.02, 0.97), shade) * 1.3;
  float mu = max(dot(d, uSunW), 0.0);
  col += sunCol() * pow(mu, 12.0) * 1.2 * (1.0 - cov * 0.6);
  float fade = smoothstep(0.012, 0.12, d.y) * (1.0 - smoothstep(0.55, 0.95, d.y) * 0.7);
  return vec4(col, cov * fade);
}
vec3 skyCol(vec3 d) {
  vec3 c = skyBase(d);
  vec4 cl = clouds(d);
  c = mix(c, cl.rgb, cl.a);
  // A low headland far off to the left, blue in the haze.
  float az = atan(d.x, -d.z);
  float land = 0.012 * smoothstep(-0.95, -0.6, az) * (1.0 - smoothstep(-0.25, 0.05, az)) * (0.7 + 0.3 * sin(az * 9.0));
  if (d.y < land && d.y > -0.01) c = mix(c, vec3(0.42, 0.5, 0.62), 0.75);
  float mu = dot(d, uSunW);
  c += sunCol() * smoothstep(0.99975, 0.9999, mu) * 40.0;
  return c;
}
`

// Beach height: a gentle slope into the sea, low swales, dunes at the sides
// near the viewer.
const SAND_GLSL = /* glsl */ `
float sandH(vec2 p) {
  float h = 0.35 + 0.032 * p.y + 0.05 * sin(p.x * 0.21 + p.y * 0.07) + 0.03 * sin(p.x * 0.5 - p.y * 0.3);
  float side = smoothstep(4.0, 11.0, abs(p.x)) * smoothstep(-16.0, -3.0, p.y);
  h += side * (1.3 + 0.5 * sin(p.x * 0.35 + 1.0) + 0.3 * sin(p.y * 0.4 + p.x * 0.2));
  return h;
}
`
function sandH(x: number, z: number) {
  const ss = (a: number, b: number, t: number) => {
    const k = Math.min(1, Math.max(0, (t - a) / (b - a)))
    return k * k * (3 - 2 * k)
  }
  let h = 0.35 + 0.032 * z + 0.05 * Math.sin(x * 0.21 + z * 0.07) + 0.03 * Math.sin(x * 0.5 - z * 0.3)
  const side = ss(4, 11, Math.abs(x)) * ss(-16, -3, z)
  h += side * (1.3 + 0.5 * Math.sin(x * 0.35 + 1) + 0.3 * Math.sin(z * 0.4 + x * 0.2))
  return h
}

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
uniform sampler2D tScene; uniform sampler2D tBloom;
uniform vec2 uRes; uniform float uTime; uniform float uFade; uniform vec3 uFadeCol; uniform float uExposure;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * 0.06;
  c = aces(c * uExposure);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.8, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.5));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

const OCEAN_FRAG = /* glsl */ `
${SKY_GLSL}
${SAND_GLSL}
uniform vec3 uCam;
varying vec3 vW;
// Height field of the swell: a few long waves from the open sea plus chop.
vec2 waveGrad(vec2 p, float t, float dist) {
  vec2 g = vec2(0.0);
  float fade = 1.0;
  for (int i = 0; i < 9; i++) {
    float fi = float(i);
    float ang = -1.57 + (kh(vec2(fi, 3.0)) - 0.5) * 1.3;
    vec2 dir = vec2(cos(ang), sin(ang));
    float wl = 9.0 * pow(0.66, fi);
    float k = 6.2831 / wl;
    float amp = wl * 0.012;
    float sp = sqrt(9.8 / k);
    float ph = dot(dir, p) * k - t * sp * k * 0.18 + fi * 1.7;
    // Small waves vanish with distance before they alias.
    fade = 1.0 - smoothstep(wl * 5.0, wl * 18.0, dist);
    g += dir * cos(ph) * amp * k * fade;
  }
  return g;
}
void main() {
  vec3 V = normalize(uCam - vW);
  float dist = length(uCam - vW);
  float depth = -sandH(vW.xz);
  if (depth < -0.02) discard;
  vec2 g = waveGrad(vW.xz, uTime, dist);
  vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 deep = vec3(0.005, 0.05, 0.11);
  vec3 shallow = vec3(0.05, 0.3, 0.3);
  vec3 body = mix(shallow, deep, smoothstep(0.0, 4.0, depth));
  // Light under the surface: the sun lighting the water itself.
  body *= 0.6 + 0.6 * max(uSunW.y, 0.0);
  // Rougher far away: the many small waves tilt the reflection up into deeper sky.
  R.y = max(R.y, 0.08 + 0.14 * smoothstep(20.0, 300.0, dist));
  R = normalize(R);
  // Clouds blur out in a moving sea: reflect the plain sky, a little brighter.
  vec3 sky = skyBase(R) * 0.8 + vec3(0.06);
  vec3 c = mix(body, sky, fres);
  float spec = pow(max(dot(R, uSunW), 0.0), 1400.0) * 90.0 + pow(max(dot(R, uSunW), 0.0), 120.0) * 0.8;
  c += sunCol() * spec;
  // Surf: lines of foam rolling in over the shallows, and the swash at the edge.
  float sd = depth / 0.032; // distance from the waterline in metres, roughly
  float swell = sin(sd * 0.55 - uTime * 1.1 + kn(vW.xz * 0.15) * 3.0);
  float n = kfbm(vW.xz * vec2(0.6, 1.4) + vec2(0.0, uTime * 0.3));
  float foam = smoothstep(0.9, 1.0, swell) * smoothstep(26.0, 6.0, sd) * smoothstep(0.45, 0.7, n);
  // The swash: a thin broken lace where each wave runs up the sand.
  float edge = sd + 0.8 * sin(uTime * 0.7 + vW.x * 0.25);
  foam += smoothstep(0.5, 0.0, abs(edge - 0.4)) * smoothstep(0.45, 0.8, kfbm(vW.xz * vec2(2.5, 6.0))) * 0.8;
  foam = clamp(foam, 0.0, 1.0);
  vec3 foamCol = vec3(0.95, 0.97, 1.0) * (0.55 + 0.6 * max(uSunW.y, 0.0)) * 1.4;
  c = mix(c, foamCol, foam * 0.85);
  // Haze toward the horizon.
  float haze = 1.0 - exp(-dist * 0.0007);
  c = mix(c, skyBase(normalize(vec3(-V.x, 0.02, -V.z))), haze);
  float a = clamp(smoothstep(-0.02, 0.5, depth) + foam, 0.0, 1.0);
  gl_FragColor = vec4(c, a);
}
`

function ripstopTexture() {
  const c = document.createElement("canvas")
  c.width = 1024
  c.height = 512
  const g = c.getContext("2d")!
  const W = 1024, H = 512
  // u runs wingtip to wingtip, v tail (bottom) to nose (top).
  const panel = (pts: [number, number][], col: string) => {
    g.fillStyle = col
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x * W, (1 - y) * H) : g.moveTo(x * W, (1 - y) * H)))
    g.closePath()
    g.fill()
  }
  g.fillStyle = "#f4efe6"
  g.fillRect(0, 0, W, H)
  // Chevrons: coral, saffron, white, navy, mirrored about the spine.
  const bands: [number, string][] = [
    [0.0, "#e8452c"],
    [0.2, "#f2a91d"],
    [0.36, "#f4efe6"],
    [0.47, "#1d2f5c"],
    [0.6, "#e8452c"],
    [0.84, "#f4efe6"],
  ]
  for (let i = 0; i < bands.length; i++) {
    const v0 = bands[i][0]
    const v1 = i + 1 < bands.length ? bands[i + 1][0] : 1.2
    for (const s of [-1, 1]) {
      const x0 = 0.5, xe = 0.5 + s * 0.5
      panel(
        [
          [x0, v0 + 0.25],
          [xe, v0 - 0.25],
          [xe, v1 - 0.25],
          [x0, v1 + 0.25],
        ],
        bands[i][1]
      )
    }
  }
  // Ripstop grid.
  g.strokeStyle = "rgba(0,0,0,0.07)"
  g.lineWidth = 1
  for (let x = 0; x < W; x += 6) {
    g.beginPath()
    g.moveTo(x, 0)
    g.lineTo(x, H)
    g.stroke()
  }
  for (let y = 0; y < H; y += 6) {
    g.beginPath()
    g.moveTo(0, y)
    g.lineTo(W, y)
    g.stroke()
  }
  // Seams down the chevrons and the spine, and the leading-edge sleeve.
  g.strokeStyle = "rgba(20,10,5,0.35)"
  g.lineWidth = 3
  for (let i = 1; i < bands.length; i++) {
    const v = bands[i][0]
    g.beginPath()
    g.moveTo(0, (1 - (v - 0.25)) * H)
    g.lineTo(W / 2, (1 - (v + 0.25)) * H)
    g.lineTo(W, (1 - (v - 0.25)) * H)
    g.stroke()
  }
  g.fillStyle = "rgba(15,15,25,0.9)"
  g.fillRect(W / 2 - 4, 0, 8, H)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** The sail: a swept delta with billow between the spars, nose along +y, front toward +z. */
function sailGeometry() {
  const NU = 28, NV = 12
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const SPAN = 1.75
  for (let j = 0; j <= NV; j++)
    for (let i = 0; i <= NU; i++) {
      const u = (i / NU) * 2 - 1
      const v = j / NV
      const a = Math.abs(u)
      const yLe = 1.0 - 1.3 * a
      const yTe = -0.05 - 0.25 * a * a
      const x = SPAN * u
      const y = yTe + (yLe - yTe) * v
      // Billow between leading edge and trailing edge, and the wings swept
      // back away from the wind.
      const z = -0.12 * Math.sin(Math.PI * v) * (1 - a * a) * (0.6 + 0.4 * Math.abs(Math.sin(a * Math.PI * 2))) - 0.32 * a
      pos.push(x, y, z)
      uv.push((u + 1) / 2, (y + 0.3) / 1.3)
    }
  for (let j = 0; j < NV; j++)
    for (let i = 0; i < NU; i++) {
      const a = j * (NU + 1) + i
      const b = a + 1
      const c = a + NU + 1
      const d = c + 1
      idx.push(a, b, d, a, d, c)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** A ribbon tail: verlet nodes, drawn as a strip that flutters as it twists. */
class Tail {
  readonly n: number
  readonly seg: number
  readonly p: Float32Array
  readonly q: Float32Array
  readonly mesh: THREE.Mesh
  private pos: Float32Array
  private nor: Float32Array
  private width: number

  constructor(n: number, seg: number, width: number, color: THREE.Color, start: THREE.Vector3) {
    this.n = n
    this.seg = seg
    this.width = width
    this.p = new Float32Array(n * 3)
    this.q = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      this.p.set([start.x, start.y - i * seg * 0.3, start.z - i * seg * 0.9], i * 3)
      this.q.set([start.x, start.y - i * seg * 0.3, start.z - i * seg * 0.9], i * 3)
    }
    this.pos = new Float32Array(n * 2 * 3)
    this.nor = new Float32Array(n * 2 * 3)
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3))
    g.setAttribute("normal", new THREE.BufferAttribute(this.nor, 3))
    const idx: number[] = []
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    g.setIndex(idx)
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, side: THREE.DoubleSide })
    this.mesh = new THREE.Mesh(g, m)
    this.mesh.frustumCulled = false
  }

  step(dt: number, root: THREE.Vector3, air: THREE.Vector3) {
    const { p, q, n, seg } = this
    p[0] = root.x
    p[1] = root.y
    p[2] = root.z
    q[0] = root.x
    q[1] = root.y
    q[2] = root.z
    const kd = 1 - Math.exp(-dt * 2.6)
    for (let i = 1; i < n; i++) {
      const o = i * 3
      for (let a = 0; a < 3; a++) {
        const v = (p[o + a] - q[o + a]) / dt
        const av = a === 0 ? air.x : a === 1 ? air.y : air.z
        const nv = v + (av - v) * kd + (a === 1 ? -1.2 * dt : 0)
        q[o + a] = p[o + a]
        p[o + a] += nv * dt
      }
    }
    for (let it = 0; it < 3; it++)
      for (let i = 1; i < n; i++) {
        const o = i * 3, o0 = o - 3
        const dx = p[o] - p[o0], dy = p[o + 1] - p[o0 + 1], dz = p[o + 2] - p[o0 + 2]
        const l = Math.hypot(dx, dy, dz) || 1e-6
        const k = (l - seg) / l
        // The root is held by the kite; the rest share the correction.
        const w0 = i === 1 ? 0 : 0.5
        const w1 = i === 1 ? 1 : 0.5
        p[o0] += dx * k * w0
        p[o0 + 1] += dy * k * w0
        p[o0 + 2] += dz * k * w0
        p[o] -= dx * k * w1
        p[o + 1] -= dy * k * w1
        p[o + 2] -= dz * k * w1
      }
  }

  draw(t: number, cam: THREE.Vector3) {
    const { p, n, pos, nor } = this
    const d = new THREE.Vector3()
    const toCam = new THREE.Vector3()
    const side = new THREE.Vector3()
    const nn = new THREE.Vector3()
    const tw = new THREE.Quaternion()
    for (let i = 0; i < n; i++) {
      const o = i * 3
      const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1)
      d.set(p[i1 * 3] - p[i0 * 3], p[i1 * 3 + 1] - p[i0 * 3 + 1], p[i1 * 3 + 2] - p[i0 * 3 + 2]).normalize()
      toCam.set(cam.x - p[o], cam.y - p[o + 1], cam.z - p[o + 2]).normalize()
      side.crossVectors(d, toCam).normalize()
      // Flutter: a twist wave running down the ribbon.
      tw.setFromAxisAngle(d, Math.sin(t * 11 - i * 0.55) * 0.9 * (i / n))
      side.applyQuaternion(tw)
      nn.crossVectors(side, d).normalize()
      const w = this.width * (1 - 0.6 * (i / n)) * 0.5
      pos[i * 6] = p[o] + side.x * w
      pos[i * 6 + 1] = p[o + 1] + side.y * w
      pos[i * 6 + 2] = p[o + 2] + side.z * w
      pos[i * 6 + 3] = p[o] - side.x * w
      pos[i * 6 + 4] = p[o + 1] - side.y * w
      pos[i * 6 + 5] = p[o + 2] - side.z * w
      for (let k = 0; k < 2; k++) {
        nor[i * 6 + k * 3] = nn.x
        nor[i * 6 + k * 3 + 1] = nn.y
        nor[i * 6 + k * 3 + 2] = nn.z
      }
    }
    const g = this.mesh.geometry
    g.attributes.position.needsUpdate = true
    g.attributes.normal.needsUpdate = true
  }
}

export default function createKite(canvas: HTMLCanvasElement): ThreeScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance" })
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.1, 3000)
  const sunW = new THREE.Vector3(0.62, 0.62, -0.48).normalize()
  const shared: Record<string, THREE.IUniform> = { uSunW: { value: sunW }, uTime: { value: 0 } }

  // ---- Sky dome.
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: shared,
    vertexShader: /* glsl */ `varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `${SKY_GLSL}\nvarying vec3 vD;\nvoid main() { vec3 d = normalize(vD); gl_FragColor = vec4(skyCol(d), 1.0); }`,
  })
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 64, 32), skyMat)
  sky.frustumCulled = false
  sky.renderOrder = -1
  scene.add(sky)

  // ---- Light.
  const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.92, 0.8), 3.0)
  sun.position.copy(sunW).multiplyScalar(60)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  const sc = sun.shadow.camera as THREE.OrthographicCamera
  sc.left = -26
  sc.right = 26
  sc.top = 26
  sc.bottom = -26
  sc.near = 1
  sc.far = 160
  sun.shadow.bias = -0.0006
  sun.shadow.normalBias = 0.04
  sun.target.position.set(0, 0, -12)
  scene.add(sun, sun.target)
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.55, 0.68, 0.95), new THREE.Color(0.62, 0.52, 0.38), 1.0))

  // ---- Beach.
  const sandGeo = new THREE.PlaneGeometry(220, 160, 220, 160)
  sandGeo.rotateX(-Math.PI / 2)
  {
    const p = sandGeo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      const z = p.getZ(i) - 50
      p.setZ(i, z)
      p.setY(i, sandH(x, z))
    }
    sandGeo.computeVertexNormals()
  }
  const sandMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.8, 0.63, 0.42), roughness: 0.95 })
  sandMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared)
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vSW = (modelMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vSW;\nuniform float uTime;\nfloat sh2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\nfloat sn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(sh2(i), sh2(i + vec2(1, 0)), f.x), mix(sh2(i + vec2(0, 1)), sh2(i + vec2(1, 1)), f.x), f.y); }`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  float wet = 1.0 - smoothstep(0.03, 0.22, vSW.y);
  float mott = sn(vSW.xz * 0.7) * 0.6 + sn(vSW.xz * 3.1) * 0.4;
  diffuseColor.rgb *= mix(0.8, 1.1, mott);
  // Grain, faded before it shimmers.
  float gf = 1.0 - smoothstep(0.3, 0.9, fwidth(vSW.x * 40.0));
  diffuseColor.rgb *= 1.0 + (sh2(floor(vSW.xz * 40.0)) - 0.5) * 0.25 * gf;
  // The wrack line: dried seaweed and bits left by the last high tide.
  float wr = smoothstep(0.06, 0.0, abs(vSW.y - 0.36 - 0.05 * sn(vSW.xz * vec2(0.08, 0.5)))) * smoothstep(0.45, 0.75, sn(vSW.xz * vec2(1.2, 4.0)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.13, 0.08), wr * 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.5, 0.48, 0.46), wet);
`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
  {
    // Wind ripples across the dry sand, fading with distance before they alias.
    vec2 q = vSW.xz;
    float ph = q.x * 34.0 + q.y * 9.0 + sn(q * 0.6) * 14.0 + sn(q * 2.3) * 4.0;
    float fw = fwidth(ph);
    float amp = 0.22 * (0.5 + sn(q * 0.35)) * (1.0 - smoothstep(0.5, 1.4, fw)) * (1.0 - wet);
    vec3 bump = vec3(cos(ph) * 0.97, 0.0, cos(ph) * 0.26) * amp;
    vec3 bv = (viewMatrix * vec4(bump, 0.0)).xyz;
    normal = normalize(normal - bv);
  }`
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.25, wet * 0.8);")
  }
  const sand = new THREE.Mesh(sandGeo, sandMat)
  sand.receiveShadow = true
  scene.add(sand)

  // ---- Sea.
  const oceanMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...shared, uCam: { value: new THREE.Vector3() } },
    vertexShader: /* glsl */ `varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: OCEAN_FRAG,
  })
  const oceanGeo = new THREE.PlaneGeometry(6000, 3000, 1, 1)
  oceanGeo.rotateX(-Math.PI / 2)
  oceanGeo.translate(0, 0, -1500 - 6)
  const ocean = new THREE.Mesh(oceanGeo, oceanMat)
  ocean.renderOrder = 1
  scene.add(ocean)

  // ---- Groyne: a line of weathered posts running out into the sea.
  {
    const postGeo = new THREE.CylinderGeometry(0.13, 0.15, 2.6, 10)
    const wood = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.24, 0.19, 0.15), roughness: 0.9 })
    const N = 34
    const posts = new THREE.InstancedMesh(postGeo, wood, N)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    for (let i = 0; i < N; i++) {
      const z = -4 - i * 1.05
      const x = -13 + i * 0.08 + Math.sin(i * 1.7) * 0.06
      const top = 0.75 - i * 0.004 + Math.sin(i * 2.3) * 0.18
      const y = sandH(x, z)
      q.setFromEuler(new THREE.Euler(Math.sin(i * 3.1) * 0.05, i, Math.sin(i * 1.3) * 0.05))
      m.compose(new THREE.Vector3(x, y + top - 1.3, z), q, new THREE.Vector3(1, 1, 1))
      posts.setMatrixAt(i, m)
    }
    posts.castShadow = posts.receiveShadow = true
    scene.add(posts)
  }

  // ---- Marram grass on the dunes.
  const grassUniforms = { uTime: shared.uTime, uGust: { value: 1 } }
  {
    const blade = new THREE.PlaneGeometry(0.028, 1, 1, 6)
    blade.translate(0, 0.5, 0)
    const p = blade.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i)
      p.setX(i, p.getX(i) * (1 - y * 0.85))
      p.setZ(i, -0.18 * y * y)
    }
    blade.computeVertexNormals()
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide })
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, grassUniforms)
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uGust;").replace(
        "#include <project_vertex>",
        `vec4 mvPosition = vec4(transformed, 1.0);
  mvPosition = instanceMatrix * mvPosition;
  vec4 wp = modelMatrix * mvPosition;
  vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float hh = clamp(transformed.y, 0.0, 1.0);
  float ph = uTime * 2.2 + root.x * 0.6 + root.z * 0.3;
  float sway = (0.35 + 0.25 * sin(ph) + 0.1 * sin(ph * 2.7)) * uGust;
  wp.z -= sway * hh * hh * 0.55 * (wp.y - root.y + 0.2);
  wp.y -= sway * hh * hh * 0.12;
  mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;`
      )
    }
    const N = 9000
    const grass = new THREE.InstancedMesh(blade, mat, N)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const col = new THREE.Color()
    let s = 5
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    let i = 0
    while (i < N) {
      // Clumps on the dunes either side, more on the right.
      const right = rnd() < 0.72
      const cx = (right ? 1 : -1) * (5 + rnd() * 10)
      const cz = -12 + rnd() * 13
      if (sandH(cx, cz) < 0.6) continue
      const k = 20 + Math.floor(rnd() * 50)
      for (let j = 0; j < k && i < N; j++, i++) {
        const r = Math.sqrt(rnd()) * 0.45
        const a = rnd() * 6.28
        const x = cx + Math.cos(a) * r
        const z = cz + Math.sin(a) * r
        q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.5, rnd() * 6.28, (rnd() - 0.5) * 0.5))
        const hgt = 0.45 + rnd() * 0.6
        m.compose(new THREE.Vector3(x, sandH(x, z) - 0.03, z), q, new THREE.Vector3(1, hgt, 1))
        grass.setMatrixAt(i, m)
        col.setRGB(0.42 + rnd() * 0.2, 0.46 + rnd() * 0.12, 0.26 + rnd() * 0.08)
        if (rnd() < 0.25) col.setRGB(0.62, 0.55, 0.36)
        grass.setColorAt(i, col)
      }
    }
    grass.castShadow = true
    grass.receiveShadow = true
    scene.add(grass)
  }

  // ---- The kite.
  const ripstop = ripstopTexture()
  const sailMat = new THREE.MeshStandardMaterial({ map: ripstop, roughness: 0.45, side: THREE.DoubleSide })
  sailMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uSunV: kiteSunV })
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uSunV;").replace(
      "#include <aomap_fragment>",
      `#include <aomap_fragment>
  {
    // Nylon lets the sun through: the sail glows when it is between you and the sun.
    vec3 V = normalize(vViewPosition);
    float through = pow(max(dot(-V, uSunV), 0.0), 4.0) * 2.2 + 0.25;
    float back = max(-dot(normal, uSunV) * (gl_FrontFacing ? 1.0 : -1.0), 0.0);
    totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.9, 0.75) * through * back * 0.9;
  }`
    )
  }
  const kiteSunV = { value: new THREE.Vector3() }
  const kite = new THREE.Group()
  const sail = new THREE.Mesh(sailGeometry(), sailMat)
  kite.add(sail)
  {
    // Carbon spars and the spreader, standing just in front of the sail.
    const carbon = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.35, metalness: 0.2 })
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
      const d = new THREE.Vector3().subVectors(b, a)
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 6), carbon)
      m.position.copy(a).add(b).multiplyScalar(0.5)
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())
      kite.add(m)
    }
    const nose = new THREE.Vector3(0, 1.0, 0.02)
    rod(nose, new THREE.Vector3(-1.75, -0.3, -0.3), 0.016)
    rod(nose, new THREE.Vector3(1.75, -0.3, -0.3), 0.016)
    rod(nose, new THREE.Vector3(0, -0.05, 0.02), 0.014)
    rod(new THREE.Vector3(-0.95, 0.2, -0.12), new THREE.Vector3(0.95, 0.2, -0.12), 0.012)
  }
  scene.add(kite)

  const tails = [
    new Tail(46, 0.2, 0.2, new THREE.Color(0.9, 0.22, 0.12), new THREE.Vector3(0, 10, -18)),
    new Tail(46, 0.2, 0.2, new THREE.Color(0.95, 0.62, 0.08), new THREE.Vector3(0, 10, -18)),
    new Tail(60, 0.2, 0.12, new THREE.Color(0.1, 0.16, 0.38), new THREE.Vector3(0, 10, -18)),
  ]
  for (const t of tails) scene.add(t.mesh)

  // Flying lines.
  const LN = 32
  const lineMat = new THREE.LineBasicMaterial({ color: new THREE.Color(0.06, 0.06, 0.07) })
  const lines = [0, 1].map(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(LN * 3), 3))
    const l = new THREE.Line(g, lineMat)
    l.frustumCulled = false
    scene.add(l)
    return l
  })

  // ---- Post.
  const hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true })
  const bloomA = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const bloomB = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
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
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 2.2 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: hdr.texture },
    tBloom: { value: bloomA.texture },
    uRes: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uExposure: { value: 0.9 },
    uFadeCol: { value: new THREE.Vector3(0.55, 0.68, 0.84) },
  })

  // ---- State.
  const f = newFlight()
  const HANDS = new THREE.Vector3(0, 1.05, 0)
  const eye = new THREE.Vector3(0.3, 1.62, 0.9)
  const kp = new THREE.Vector3()
  const radial = new THREE.Vector3()
  const ePhi = new THREE.Vector3()
  const eTh = new THREE.Vector3()
  const head = new THREE.Vector3()
  const xAx = new THREE.Vector3()
  const basis = new THREE.Matrix4()
  const air = new THREE.Vector3()
  const tmp = new THREE.Vector3()
  const look = new THREE.Vector3()
  const lookS = new THREE.Vector3(0, 12, -26)
  let size: [number, number] = [0, 0]
  let shown = 0
  let wasPressed = false
  let pressX = 0.5
  let pressT = 0
  let lastInput = -99
  let tug = 0
  let simT = 0
  let first = true

  function place() {
    const ct = Math.cos(f.theta), st = Math.sin(f.theta), cp = Math.cos(f.phi), sp = Math.sin(f.phi)
    radial.set(ct * sp, st, -ct * cp)
    kp.copy(HANDS).addScaledVector(radial, LINE)
    eTh.set(-st * sp, ct, st * cp) // toward the zenith
    ePhi.set(cp, 0, sp) // to the flyer's right
    head.copy(eTh).multiplyScalar(Math.cos(f.psi)).addScaledVector(ePhi, Math.sin(f.psi))
    // Sail faces the flyer, nose along the heading.
    const zAx = tmp.copy(radial).negate()
    xAx.crossVectors(head, zAx).normalize()
    basis.makeBasis(xAx, head, zAx)
    kite.position.copy(kp)
    kite.quaternion.setFromRotationMatrix(basis)
    kite.updateMatrixWorld()
  }

  function stepWorld(dt: number, t: number, steer: number, pull: number, wind = 1) {
    const gust = 1 + 0.12 * Math.sin(t * 0.7) + 0.07 * Math.sin(t * 1.9 + 1)
    fly(f, dt, steer, pull, gust, wind)
    place()
    // The tails trail from the trailing edge into the moving air.
    air.set(0, 0.4, -7.5 * gust * wind)
    const roots = [new THREE.Vector3(-0.9, -0.15, -0.2), new THREE.Vector3(0.9, -0.15, -0.2), new THREE.Vector3(0, -0.06, 0)]
    tails.forEach((tl, i) => tl.step(dt, roots[i].applyMatrix4(kite.matrixWorld), air))
  }

  function drawLines() {
    const sag = 0.35 + 3.0 / Math.max(4, f.speed)
    lines.forEach((l, k) => {
      const s = k ? 1 : -1
      const hand = tmp.set(HANDS.x + s * 0.22, HANDS.y, HANDS.z)
      const bridle = new THREE.Vector3(s * 0.55, 0.35, 0.3).applyMatrix4(kite.matrixWorld)
      const arr = (l.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array
      for (let i = 0; i < LN; i++) {
        const u = i / (LN - 1)
        const b = 4 * u * (1 - u)
        arr[i * 3] = hand.x + (bridle.x - hand.x) * u
        arr[i * 3 + 1] = hand.y + (bridle.y - hand.y) * u - sag * b
        arr[i * 3 + 2] = hand.z + (bridle.z - hand.z) * u - sag * 0.6 * b
      }
      l.geometry.attributes.position.needsUpdate = true
    })
  }

  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    const s = Math.min(1, Math.sqrt(2.0e6 / (w * h)))
    const sw = Math.max(4, Math.round(w * s))
    const sh = Math.max(4, Math.round(h * s))
    hdr.setSize(sw, sh)
    bloomA.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    bloomB.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    finalMat.uniforms.uRes.value.set(w, h)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    const aspect = w / h
    camera.aspect = aspect
    const hfov = THREE.MathUtils.degToRad(54)
    const vfovFromH = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / aspect))
    camera.fov = THREE.MathUtils.clamp(vfovFromH, 56, 84)
    camera.updateProjectionMatrix()
  }

  const compileFor = async (root: THREE.Object3D, cam: THREE.Camera, target: THREE.WebGLRenderTarget | null) => {
    renderer.setRenderTarget(target)
    await renderer.compileAsync(root, cam)
  }

  return {
    async prepare() {
      await compileFor(scene, camera, hdr)
      const post = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
        const qm = new THREE.Mesh(fsQuad.geometry, mat)
        qm.frustumCulled = false
        return compileFor(qm, fsCam, rt)
      }
      await Promise.all([post(brightMat, bloomA), post(blurMat, bloomB), post(finalMat, null)])
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const windK = inputs.controls.wind ?? 1
      shared.uTime.value = t
      grassUniforms.uGust.value = windK * (1 + 0.15 * Math.sin(t * 0.7))

      if (first) {
        // Already flying when the page opens: tails streaming, mid-loop.
        first = false
        for (let i = 0; i < 240; i++) {
          simT += 1 / 60
          stepWorld(1 / 60, simT - 4, autopilot(f, simT - 4), 0)
        }
        renderer.shadowMap.needsUpdate = true
      }

      // The lines in your hands: drag sideways to pull one line and turn,
      // hold for power; a quick tap is a tug.
      const pressed = inputs.pressed ?? false
      if (pressed && !wasPressed) {
        pressX = inputs.mouse[0]
        pressT = t
      }
      if (!pressed && wasPressed && t - pressT < 0.25 && Math.abs(inputs.mouse[0] - pressX) < 0.02) tug = 1
      wasPressed = pressed
      if (pressed || (inputs.pointer ?? 0) > 0.05) lastInput = t
      let steer = 0
      let pull = 0
      if (pressed) {
        steer = THREE.MathUtils.clamp((inputs.mouse[0] - pressX) * 5.5, -1, 1)
        pull = Math.min(1, (t - pressT) / 0.3)
      } else if (t - lastInput > 3.5) steer = autopilot(f, t)
      tug *= Math.exp(-dt * 3)
      pull = Math.max(pull, tug)

      const sub = 2
      for (let i = 0; i < sub; i++) {
        simT += dt / sub
        stepWorld(dt / sub, simT, steer, pull, windK)
      }
      drawLines()

      // Camera: standing behind the flyer, following the kite a little.
      const aspect = w / h
      const tall = 1 - THREE.MathUtils.smoothstep(aspect, 0.6, 1.2)
      camera.position.copy(eye)
      camera.position.x += (inputs.mouse[0] - 0.5) * 0.25
      tmp.subVectors(kp, camera.position)
      const elev = Math.atan2(tmp.y, Math.hypot(tmp.x, tmp.z))
      const az = Math.atan2(tmp.x, -tmp.z)
      const pitch = THREE.MathUtils.clamp(0.2 + 0.5 * (elev - 0.4), 0.12, 0.5)
      // Keep the kite well inside the frame wherever it flies.
      const vh = THREE.MathUtils.degToRad(camera.fov) / 2
      const hh = Math.atan(Math.tan(vh) * camera.aspect)
      let yaw = az * (0.45 + tall * 0.2)
      yaw = THREE.MathUtils.clamp(yaw, az - hh * 0.5, az + hh * 0.5)
      const pitchK = Math.min(1.1, Math.max(pitch, elev - vh * 0.5))
      look.set(Math.sin(yaw) * Math.cos(pitchK), Math.sin(pitchK), -Math.cos(yaw) * Math.cos(pitchK)).multiplyScalar(30).add(camera.position)
      lookS.lerp(look, 1 - Math.exp(-dt * 4))
      camera.lookAt(lookS)
      camera.updateMatrixWorld()
      for (const tl of tails) tl.draw(t, camera.position)
      ;(oceanMat.uniforms.uCam.value as THREE.Vector3).copy(camera.position)
      kiteSunV.value.copy(sunW).transformDirection(camera.matrixWorldInverse)

      renderer.setRenderTarget(hdr)
      renderer.render(scene, camera)
      pass(brightMat, bloomA)
      blurMat.uniforms.tSrc.value = bloomA.texture
      blurMat.uniforms.uDir.value.set(1 / bloomA.width, 0)
      pass(blurMat, bloomB)
      blurMat.uniforms.tSrc.value = bloomB.texture
      blurMat.uniforms.uDir.value.set(0, 1 / bloomA.height)
      pass(blurMat, bloomA)
      shown += dt
      finalMat.uniforms.uFade.value = THREE.MathUtils.smoothstep(shown, 0.02, 0.7)
      finalMat.uniforms.uTime.value = t
      pass(finalMat, null)
    },
    dispose() {
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
        else mat?.dispose()
      })
      ripstop.dispose()
      for (const rt of [hdr, bloomA, bloomB]) rt.dispose()
      for (const mm of [brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      renderer.dispose()
    },
  }
}
