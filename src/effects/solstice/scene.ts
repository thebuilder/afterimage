import * as THREE from "three"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { smoothOut } from "../three/smooth"
import { LIGHT_GLSL, NOISE_GLSL, SKY_FRAG, SKY_GLSL, SKY_VERT, SNOW_GLSL } from "./light"
import { type StoneShape, noise3, stoneGeometry, stoneMaterial } from "./stones"

/**
 * Solstice. A ring of weathered standing stones on a snowy moor on the
 * shortest day of the year. The sun runs its low winter arc from south-east
 * to south-west and sets through a great stone gate on the far side of the
 * ring, so for a few minutes a blade of light runs across the snow between
 * the gate's shadows. Drag sideways to hold the day in your hand: the sun
 * runs forward or back, the long blue shadows wheel over the snow like a
 * sundial, and a flick lets it coast. Left alone the day runs by itself,
 * the night quickly, under stars.
 *
 * Units are metres. +x is east, -z is north. The sun's place comes from the
 * real formula for latitude 51 degrees north on 21 December, and the gate
 * stands where the sun sets as seen across the ring from the camera.
 */

const LAT = THREE.MathUtils.degToRad(51.2)
const DEC = THREE.MathUtils.degToRad(-23.44)
const D2R = Math.PI / 180

/** Sun elevation and azimuth (radians, azimuth from north through east) at a solar hour. */
function sunAt(hour: number) {
  const H = (hour - 12) * 15 * D2R
  const el = Math.asin(Math.sin(LAT) * Math.sin(DEC) + Math.cos(LAT) * Math.cos(DEC) * Math.cos(H))
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(LAT) - Math.tan(DEC) * Math.cos(LAT)) + Math.PI
  return { el, az }
}
const dirOf = (el: number, az: number, out = new THREE.Vector3()) => out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))

// The hour the sun stands at 3.4 degrees on the way down, and its bearing then: the gate's line.
let SET_HOUR = 15.5
for (let i = 0; i < 40; i++) {
  const e = sunAt(SET_HOUR).el - 3.4 * D2R
  SET_HOUR -= e / (sunAt(SET_HOUR + 0.01).el - sunAt(SET_HOUR).el) * 0.01
}
const GATE_AZ = sunAt(SET_HOUR).az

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
  gl_FragColor = vec4(min(c * max(l - uThreshold, 0.0) / max(l, 1e-4), vec3(40.0)), 1.0);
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
// Sunlight in the ice mist: walk each line of sight through the ring and ask
// whether the sun gets there past the stones.
const AIR_FRAG = /* glsl */ `
${SKY_GLSL}
${NOISE_GLSL}
${LIGHT_GLSL}
uniform sampler2D tScene; uniform mat4 uBack; uniform float uTime;
varying vec2 vUv;
void main() {
  float z = texture2D(tScene, vUv).r;
  vec4 w = uBack * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0);
  vec3 v = w.xyz / w.w - uCam;
  float d = length(v);
  vec3 dir = v / d;
  float end = min(d, 62.0);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  const int N = 22;
  float sum = 0.0, step_ = end / float(N);
  for (int i = 0; i < N; i++) {
    vec3 p = uCam + dir * step_ * (float(i) + jit);
    float dens = exp(-max(p.y - 0.4, 0.0) / 2.9) * (0.55 + 0.9 * sn(p.xz * 0.16 + vec2(uTime * 0.05, p.y * 0.4)));
    if (dens < 0.02) continue;
    vec3 q = (uShade * vec4(p, 1.0)).xyz;
    float lit = 1.0;
    if (min(q.x, q.y) > 0.0 && max(q.x, q.y) < 1.0) lit = texture(tShade, vec3(q.xy, min(q.z, 0.9998)));
    sum += dens * lit * step_;
  }
  float mu = max(dot(dir, uKey), 0.0);
  gl_FragColor = vec4(uKeyCol * sum * (0.0005 + 0.0016 * pow(mu, 8.0) + 0.0018 * pow(mu, 60.0)), 1.0);
}
`
const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tAir;
uniform vec2 uRes; uniform float uTime; uniform float uFade; uniform vec3 uFadeCol; uniform float uExposure;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  c += texture2D(tAir, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * 0.16;
  c = aces(c * uExposure);
  // A little deeper in the shadows and richer in colour, like a slow slide film.
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, 1.22), 0.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.78, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.5));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

export default function create(canvas: HTMLCanvasElement): ThreeScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: true })
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.setClearColor(0xffffff, 1)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.3, 3000)
  const geos: THREE.BufferGeometry[] = []
  const mats: THREE.Material[] = []
  const texs: THREE.Texture[] = []

  let seed = 21
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

  // ---- The shade: the stones' depth as the sun sees them, compared in hardware.
  const BOX = { w: 56, h: 30, near: 20, far: 220 }
  const shadeDepth = new THREE.DepthTexture(2560, 1408, THREE.UnsignedIntType)
  shadeDepth.compareFunction = THREE.LessEqualCompare
  shadeDepth.minFilter = shadeDepth.magFilter = THREE.LinearFilter
  const shade = new THREE.WebGLRenderTarget(2560, 1408, { type: THREE.FloatType, format: THREE.RedFormat, depthTexture: shadeDepth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  const shadeCam = new THREE.OrthographicCamera(-BOX.w / 2, BOX.w / 2, BOX.h / 2, -BOX.h / 2, BOX.near, BOX.far)
  const shadeMat = new THREE.ShaderMaterial({
    vertexShader: "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "void main() { gl_FragColor = vec4(gl_FragCoord.z); }",
    side: THREE.DoubleSide,
  })
  mats.push(shadeMat)

  // Shared light state for every shader.
  const U = {
    uSun: { value: new THREE.Vector3(0, 0.2, 1) },
    uSunCol: { value: new THREE.Vector3(1, 0.8, 0.6) },
    uDay: { value: 1 },
    uTwi: { value: 0 },
    uNight: { value: 0 },
    uTime: { value: 0 },
    uCam: { value: new THREE.Vector3() },
    uMoon: { value: new THREE.Vector3(0, 1, 0) },
    uKey: { value: new THREE.Vector3(0, 1, 0) },
    uKeyCol: { value: new THREE.Vector3() },
    uUp: { value: new THREE.Vector3() },
    uDown: { value: new THREE.Vector3() },
    uLow: { value: new THREE.Vector3() },
    tShade: { value: shadeDepth },
    tDepth: { value: shade.texture },
    uShade: { value: new THREE.Matrix4() },
    uBox: { value: new THREE.Vector4(BOX.w, BOX.h, BOX.far - BOX.near, 0) },
    uGround: { value: 0 },
  }

  // ---- The ground: a moor of low hills, a ridge to the south-west, flattened round the ring.
  const RING_R = 14
  const heaps: { x: number; z: number; r: number; h: number }[] = []
  function moor(x: number, z: number) {
    const r = Math.hypot(x, z)
    const n = (a: number, b: number) => Math.sin(a) * Math.cos(b)
    let h = n(x * 0.011 + 1.3, z * 0.013) * 4.0 + n(x * 0.027 - 2.0, z * 0.021 + 0.7) * 1.6 + n(x * 0.06, z * 0.071 + 3.0) * 0.5
    h -= 2.2
    // The ring stands on a slight rise.
    h = h * THREE.MathUtils.smoothstep(r, 26, 110) + Math.max(0, 0.7 - r * 0.012)
    // A long low ridge across the sunset, far enough to sit just under the gate.
    const along = Math.sin(GATE_AZ) * x - Math.cos(GATE_AZ) * z
    h += THREE.MathUtils.smoothstep(along, 260, 520) * (3 + Math.sin(x * 0.009 + z * 0.006) * 2)
    // Hills behind the camera and to the sides rise higher.
    h += THREE.MathUtils.smoothstep(-along, 120, 600) * 26
    return h
  }
  /** The moor with the snow that has drifted against the stones. */
  function ground(x: number, z: number) {
    let h = moor(x, z)
    for (const k of heaps) {
      // Heaped on the lee side, scoured to a hollow on the windward one.
      const dx = x - k.x, dz = z - k.z
      const lee = -dx * 0.75 + dz * 0.65
      const q = (dx * dx + dz * dz) / (k.r * k.r)
      if (q > 9) continue
      h += k.h * Math.exp(-q * (lee > 0 ? 0.62 : 1.5)) * (1 + 0.6 * THREE.MathUtils.clamp(lee / k.r, -1, 1))
    }
    return h
  }

  const pathStart = new THREE.Vector2(36, -2)
  const pathDir = new THREE.Vector2(-1, -0.25).normalize()

  // ---- Stones.
  const stoneMat = stoneMaterial(U)
  mats.push(stoneMat)
  const stones: THREE.Mesh[] = []
  function setStone(g: THREE.BufferGeometry, x: number, y: number, z: number, yaw: number, leanX = 0, leanZ = 0) {
    geos.push(g)
    const m = new THREE.Mesh(g, stoneMat)
    m.position.set(x, y, z)
    m.rotation.set(leanX, yaw, leanZ, "YXZ")
    scene.add(m)
    stones.push(m)
    return m
  }
  /** A stone standing `h` out of the snow, with half a metre more below. */
  function standing(x: number, z: number, yaw: number, w: number, h: number, d: number, s: number, shape: StoneShape, lean = 0.1) {
    setStone(stoneGeometry(w, h + 0.5, d, s, shape), x, moor(x, z) + h / 2 - 0.25, z, yaw, lean * (rnd() - 0.5), lean * (rnd() - 0.5))
    heaps.push({ x, z, r: 0.75 + w * 0.55, h: 0.20 + rnd() * 0.16 })
  }

  // Bearing from the centre: azimuth to (x, z).
  const at = (az: number, r: number) => new THREE.Vector2(Math.sin(az) * r, -Math.cos(az) * r)
  const camAz = GATE_AZ + Math.PI

  // The gate: two tall uprights across the sunset line, with a lintel.
  {
    const g = at(GATE_AZ, RING_R + 0.6)
    const across = new THREE.Vector2(Math.cos(GATE_AZ), Math.sin(GATE_AZ)) // perpendicular to the bearing
    const H = 6.3
    for (const s of [-1, 1]) {
      const p = g.clone().addScaledVector(across, s * 2.0)
      standing(p.x, p.y, -GATE_AZ, 2.35, H, 1.5, 40 + s, { taper: 0.14, rough: 0.72 }, 0)
    }
    setStone(stoneGeometry(6.3, 1.15, 1.6, 77, { taper: 0.03, rough: 0.55, slab: true }), g.x, moor(g.x, g.y) + H + 0.42, g.y, -GATE_AZ, 0, 0.012)
  }

  // The ring: some stones standing, a pair still carrying its lintel, a few
  // fallen or broken, a gap where the path comes in.
  {
    const N = 20
    for (let i = 0; i < N; i++) {
      const a = GATE_AZ + ((i + 0.5) / N) * Math.PI * 2
      const da = Math.atan2(Math.sin(a - GATE_AZ), Math.cos(a - GATE_AZ))
      if (Math.abs(da) < 0.30) continue // the gate's place
      const dc = Math.atan2(Math.sin(a - camAz), Math.cos(a - camAz))
      if (Math.abs(dc) < 0.55) continue // the entrance facing the camera
      const p = at(a + (rnd() - 0.5) * 0.05, RING_R + (rnd() - 0.5) * 0.7)
      const kind = rnd()
      const w = 1.7 + rnd() * 0.8
      const d = 1.0 + rnd() * 0.45
      const yaw = -a + (rnd() - 0.5) * 0.35
      if (kind < 0.14) {
        // Fallen: lying on its side, half buried in snow.
        const len = 3.4 + rnd()
        setStone(stoneGeometry(len, d * 0.9, w, 100 + i, { taper: 0.1, slab: true }), p.x, moor(p.x, p.y) + d * 0.22, p.y, yaw + 1.2 + (rnd() - 0.5) * 0.6, 0.04, 0.05)
        heaps.push({ x: p.x, z: p.y, r: 2.0, h: 0.26 })
      } else if (kind < 0.24) standing(p.x, p.y, yaw, w, 1.2 + rnd() * 0.7, d, 100 + i, { taper: 0.05, rough: 1.2 }, 0.12)
      else standing(p.x, p.y, yaw, w, 3.4 + rnd() * 1.3, d, 100 + i, { taper: 0.26 }, 0.12)
    }
    // The altar: a long flat stone lying near the middle, off the line.
    const al = at(GATE_AZ + 1.3, 3.4)
    setStone(stoneGeometry(3.9, 0.85, 1.3, 300, { taper: 0.02, rough: 0.8, slab: true }), al.x, moor(al.x, al.y) + 0.22, al.y, -GATE_AZ + 0.35, 0.02, 0.03)
    heaps.push({ x: al.x, z: al.y, r: 2.1, h: 0.22 })
    // An outlier close by the camera, off the line, leaning: the near frame of the picture.
    const p = at(camAz - 0.55, 14.6)
    standing(p.x, p.y, -camAz + 0.55, 2.1, 4.2, 1.5, 412, { taper: 0.3, rough: 1.15 }, 0)
    stones[stones.length - 1].rotation.z = 0.10
  }
  U.uGround.value = moor(9, 9)

  // ---- Snow: a fine patch round the ring laid over a coarse moor.
  const snowMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uPath: { value: new THREE.Vector4() } },
    vertexShader: /* glsl */ `
varying vec3 vP; varying vec3 vN;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz; vN = normal;
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: /* glsl */ `
${SKY_GLSL}
${NOISE_GLSL}
${LIGHT_GLSL}
${SNOW_GLSL}
uniform float uTime; varying vec3 vP; varying vec3 vN;
void main() {
  vec2 p = vP.xz;
  float dist = length(vP - uCam);
  vec3 V = (uCam - vP) / dist;
  // The ground lies almost along the eye, so a pixel is far longer than wide.
  float wide = dist * 0.0011;
  float fp = wide / max(V.y, 0.03);
  float e = max(0.012, wide * 1.6);
  float h0 = snowH(p);
  vec2 g = vec2(snowH(p + vec2(e, 0.0)) - h0, snowH(p + vec2(0.0, e)) - h0) / e;
  g *= 1.0 - smoothstep(0.30, 2.4, fp) * 0.8;
  vec3 n0 = normalize(vN);
  vec3 N = normalize(n0 + vec3(-g.x, 0.0, -g.y));

  // Where the snow lies thin on the far moor, dead grass and heather show through.
  float thin = smoothstep(0.46, 0.70, sfbm(p * 0.028)) * smoothstep(40.0, 130.0, length(p)) * smoothstep(0.36, 0.60, sfbm(p * vec2(0.35, 0.35)));
  vec3 alb = mix(vec3(0.84, 0.865, 0.905), vec3(0.20, 0.155, 0.10), thin * 0.62);
  vec2 boot = prints(p);
  alb *= 1.0 - boot.x * vec3(0.30, 0.24, 0.15);

  float sh = sunlit(vP, n0);
  float nl = dot(N, uKey);
  // Snow is not a wall: light goes in, wanders, and comes out past the edge
  // of its own shade, so slopes turned a little away still glow.
  float dif = max((nl + 0.055) / 1.055, 0.0);
  float ao = 1.0 - boot.x * 0.35;
  vec3 c = alb * (uKeyCol * dif * sh + around(N) * ao);
  // Toward a low sun the crystals throw it forward: a road of light.
  float mu = max(dot(-V, uKey), 0.0);
  float slope = clamp(0.5 + 2.4 * dot(N.xz - n0.xz, uKey.xz), 0.0, 1.6);
  c += uKeyCol * sh * (pow(mu, 9.0) * 0.050 + pow(mu, 90.0) * 0.12) * slope * alb * smoothstep(0.02, 0.10, uKey.y + 0.03);

  // Single crystals: points of light a pixel across, whatever the distance,
  // each showing only while it faces the right way.
  if (dist < 60.0) {
    float lv = floor(log2(max(dist, 1.0) * 0.55));
    for (int k = 0; k < 2; k++) {
      float size = 0.055 * exp2(lv + float(k));
      vec2 q = p / size + float(k) * 13.7;
      vec2 id = floor(q);
      float hs = sh1(id + 3.1);
      if (hs < 0.80) continue;
      vec2 o = vec2(sh1(id + 7.7), sh1(id + 1.3)) * 0.6 + 0.2;
      vec2 off = (fract(q) - o) * size;
      vec2 away = normalize(p - uCam.xz);
      vec2 s = vec2(dot(off, vec2(-away.y, away.x)) / wide, dot(off, away) / fp);
      float turn = sin(hs * 700.0 + dot(uCam.xz, vec2(9.0, 7.0)) * (1.0 + hs) + uTime * 0.35 * hs);
      float shows = smoothstep(0.55, 1.0, turn) * (1.0 - fract(log2(max(dist, 1.0) * 0.55)) * (k == 0 ? 1.0 : 0.0));
      vec3 tint = mix(vec3(1.0), 0.6 + 0.8 * vec3(sh1(id), sh1(id + 9.0), sh1(id + 5.0)), 0.45);
      c += (uKeyCol * sh * 1.5 + uUp * 0.35) * tint * shows * exp(-dot(s, s) * 1.3) * (0.4 + 1.6 * mu);
    }
  }
  gl_FragColor = vec4(hazed(c, vP), 1.0);
}`,
  })
  mats.push(snowMat)
  {
    const lay = (n: number, place: (u: number, v: number) => [number, number], height: (x: number, z: number) => number) => {
      const g = new THREE.PlaneGeometry(2, 2, n, n)
      g.rotateX(-Math.PI / 2)
      const pos = g.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < pos.count; i++) {
        const [x, z] = place(pos.getX(i), pos.getZ(i))
        pos.setXYZ(i, x, height(x, z), z)
      }
      g.computeVertexNormals()
      geos.push(g)
      scene.add(new THREE.Mesh(g, snowMat))
    }
    const PATCH = 40
    lay(300, (u, v) => [u * PATCH, v * PATCH], ground)
    const inner = PATCH - 1.5
    lay(
      260,
      (u, v) => [Math.sign(u) * Math.pow(Math.abs(u), 2.2) * 1500, Math.sign(v) * Math.pow(Math.abs(v), 2.2) * 1500],
      (x, z) => moor(x, z) - 1.6 * THREE.MathUtils.smoothstep(inner + 1.5 - Math.max(Math.abs(x), Math.abs(z)), 0, 12)
    )
  }

  // ---- Dead grass poking through the snow in clumps, bent over by the wind
  // and lit through from behind.
  {
    const verts: number[] = []
    const tip: number[] = []
    const B = 17
    const P = 4
    for (let b = 0; b < B; b++) {
      const a = rnd() * Math.PI * 2
      const hgt = 0.22 + rnd() * 0.46
      const lean = 0.05 + rnd() * 0.30
      const ox = (rnd() - 0.5) * 0.22, oz = (rnd() - 0.5) * 0.22
      const face = rnd() * Math.PI
      const point = (k: number, side: number) => {
        const t = k / P
        const wd = 0.0065 * (1 - t * t) * side
        const out2 = lean * t * t
        verts.push(ox + Math.cos(a) * out2 + Math.cos(face) * wd, hgt * (t - 0.25 * lean * t * t), oz + Math.sin(a) * out2 + Math.sin(face) * wd)
        tip.push(t)
      }
      for (let k = 0; k < P; k++) {
        point(k, -1)
        point(k, 1)
        point(k + 1, -1)
        point(k + 1, -1)
        point(k, 1)
        point(k + 1, 1)
      }
    }
    const blade = new THREE.BufferGeometry()
    blade.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3))
    blade.setAttribute("tip", new THREE.Float32BufferAttribute(tip, 1))
    geos.push(blade)
    const grassMat = new THREE.ShaderMaterial({
      uniforms: U,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
attribute float tip; uniform float uTime;
varying vec3 vP; varying float vT; varying float vH;
void main() {
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vec2 o = instanceMatrix[3].xz;
  float gust = sin(uTime * 1.7 + o.x * 0.35 + o.y * 0.2) * 0.5 + sin(uTime * 4.3 + o.x * 2.0) * 0.18;
  w.xz += vec2(-0.75, 0.65) * tip * tip * (0.07 + 0.045 * gust);
  vP = w.xyz; vT = tip; vH = fract(o.x * 7.13 + o.y * 3.7);
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
      fragmentShader: /* glsl */ `
${SKY_GLSL}
${NOISE_GLSL}
${LIGHT_GLSL}
varying vec3 vP; varying float vT; varying float vH;
void main() {
  vec3 V = normalize(uCam - vP);
  float sh = sunlit(vP, vec3(0.0, 1.0, 0.0));
  float mu = max(dot(-V, uKey), 0.0);
  vec3 alb = mix(vec3(0.23, 0.150, 0.070), vec3(0.44, 0.30, 0.15), vT * 0.7 + 0.3 * vH);
  vec3 c = alb * (uKeyCol * sh * (0.15 + 0.28 * pow(mu, 6.0)) + around(vec3(0.0, 0.4, 0.0)) * (0.45 + 0.55 * vT));
  // Rime on the tips.
  c = mix(c, vec3(0.85) * (uKeyCol * sh * 0.5 + uUp), smoothstep(0.72, 1.0, vT) * 0.45);
  gl_FragColor = vec4(hazed(c, vP), 1.0);
}`,
    })
    mats.push(grassMat)
    const COUNT = 2600
    const grass = new THREE.InstancedMesh(blade, grassMat, COUNT)
    const m4 = new THREE.Matrix4()
    const qq = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    let n = 0
    const cam = at(camAz, 24)
    for (let tries = 0; tries < 60000 && n < COUNT; tries++) {
      const cx = (rnd() - 0.5) * 150, cz = (rnd() - 0.5) * 150
      const c = noise3(cx * 0.085, 0, cz * 0.085, 5) * 0.7 + noise3(cx * 0.4, 0, cz * 0.4, 6) * 0.3
      if (c < 0.55) continue
      // Nothing right in front of the lens, and a clean line to the gate.
      if (Math.hypot(cx - cam.x, cz - cam.y) < 6) continue
      const line = cx * Math.cos(GATE_AZ) + cz * Math.sin(GATE_AZ)
      if (Math.abs(line) < 2.2 && Math.hypot(cx, cz) < 30) continue
      const k = 2 + Math.floor(rnd() * 7)
      for (let j = 0; j < k && n < COUNT; j++) {
        const x = cx + (rnd() - 0.5) * 1.1, z = cz + (rnd() - 0.5) * 1.1
        const s = 0.55 + rnd() * 0.75
        qq.setFromAxisAngle(up, rnd() * 6.28)
        m4.compose(new THREE.Vector3(x, ground(x, z) - 0.05, z), qq, new THREE.Vector3(s, s * (0.7 + rnd() * 0.5), s))
        grass.setMatrixAt(n++, m4)
      }
    }
    grass.count = n
    grass.frustumCulled = false
    scene.add(grass)
  }

  // ---- Bare winter trees along the far hills, drawn branch by branch once
  // and stood up as cards, too far away to turn.
  {
    const S = 512
    const page = document.createElement("canvas")
    page.width = S * 4
    page.height = S
    const ctx = page.getContext("2d") as CanvasRenderingContext2D
    ctx.strokeStyle = "#fff"
    ctx.lineCap = "round"
    const grow = (x: number, y: number, a: number, len: number, wd: number, left: number) => {
      const bend = (rnd() - 0.5) * 0.35
      const mx = x + Math.cos(a) * len * 0.5, my = y - Math.sin(a) * len * 0.5
      const x1 = mx + Math.cos(a + bend) * len * 0.5, y1 = my - Math.sin(a + bend) * len * 0.5
      ctx.lineWidth = Math.max(wd, 0.75)
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.quadraticCurveTo(mx, my, x1, y1)
      ctx.stroke()
      if (left === 0) return
      const kids = left > 3 ? 3 : 2 + (rnd() < 0.6 ? 1 : 0)
      for (let i = 0; i < kids; i++) {
        const spread = (i / Math.max(kids - 1, 1) - 0.5) * (1.05 + rnd() * 0.5) + (rnd() - 0.5) * 0.24
        // Twigs turn back up toward the light.
        const to = a + spread
        grow(x1, y1, to + (Math.PI / 2 - to) * 0.16, len * (kids === 3 && i === 1 ? 0.92 : 0.64 + rnd() * 0.18), wd * 0.62, left - 1)
      }
    }
    for (let k = 0; k < 4; k++) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(k * S, 0, S, S)
      ctx.clip()
      grow((k + 0.5) * S, S, Math.PI / 2, S * (0.165 + 0.03 * rnd()), 12, 7)
      ctx.restore()
    }
    const tex = new THREE.CanvasTexture(page)
    tex.generateMipmaps = true
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.anisotropy = 4
    texs.push(tex)
    const card = new THREE.PlaneGeometry(1, 1)
    card.translate(0, 0.5, 0)
    geos.push(card)
    const COUNT = 420
    const kind = new Float32Array(COUNT)
    card.setAttribute("kind", new THREE.InstancedBufferAttribute(kind, 1))
    const treeMat = new THREE.ShaderMaterial({
      uniforms: { ...U, tTree: { value: tex } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
attribute float kind; varying vec3 vP; varying vec2 vT; varying float vY;
void main() {
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vP = w.xyz; vY = uv.y; vT = vec2((kind + uv.x) * 0.25, uv.y);
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
      fragmentShader: /* glsl */ `
${SKY_GLSL}
${NOISE_GLSL}
${LIGHT_GLSL}
uniform sampler2D tTree; varying vec3 vP; varying vec2 vT; varying float vY;
void main() {
  float a = texture2D(tTree, vT, -0.7).a;
  a = clamp(a * 1.35, 0.0, 1.0);
  if (a < 0.01) discard;
  vec3 c = vec3(0.075, 0.062, 0.058) * (around(vec3(0.0, 0.5, 0.0)) * 1.2 + uKeyCol * 0.10);
  // Rimed twigs catch what light there is.
  c += vec3(0.34, 0.36, 0.42) * uUp * smoothstep(0.35, 1.0, vY) * 0.55;
  gl_FragColor = vec4(hazed(c, vP), a);
}`,
    })
    mats.push(treeMat)
    const trees = new THREE.InstancedMesh(card, treeMat, COUNT)
    const m4 = new THREE.Matrix4()
    const qq = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    let n = 0
    for (let c = 0; c < 30 && n < COUNT; c++) {
      // Hedgerows and copses on bearings across the far side, thinning toward the sunset line.
      const a = GATE_AZ + (c / 29 - 0.5) * 2.7 + (rnd() - 0.5) * 0.05
      const r = 170 + rnd() * 330
      const k = Math.abs(a - GATE_AZ) < 0.10 ? 3 : 7 + Math.floor(rnd() * 13)
      for (let i = 0; i < k && n < COUNT; i++) {
        const b = a + (rnd() - 0.5) * 0.16
        if (Math.abs(b - GATE_AZ) < 0.022) continue
        const q = r + (rnd() - 0.5) * 40
        const x = Math.sin(b) * q, z = -Math.cos(b) * q
        const hgt = 7 + rnd() * 9
        qq.setFromAxisAngle(up, -b)
        m4.compose(new THREE.Vector3(x, moor(x, z) - 0.6, z), qq, new THREE.Vector3(hgt * (rnd() < 0.5 ? -1 : 1), hgt, 1))
        kind[n] = Math.floor(rnd() * 4)
        trees.setMatrixAt(n++, m4)
      }
    }
    trees.count = n
    trees.frustumCulled = false
    trees.renderOrder = 1
    scene.add(trees)
  }

  // ---- Sky dome.
  const skyMat = new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: U, side: THREE.BackSide, depthWrite: false })
  mats.push(skyMat)
  const skyGeo = new THREE.SphereGeometry(2400, 48, 24)
  geos.push(skyGeo)
  const sky = new THREE.Mesh(skyGeo, skyMat)
  sky.frustumCulled = false
  scene.add(sky)

  // ---- Falling snow: a box of flakes round the camera, moved entirely on the GPU.
  const FLAKES = 2400
  const flakeGeo = new THREE.BufferGeometry()
  {
    const p = new Float32Array(FLAKES * 3)
    for (let i = 0; i < FLAKES; i++) {
      p[i * 3] = rnd()
      p[i * 3 + 1] = rnd()
      p[i * 3 + 2] = rnd()
    }
    flakeGeo.setAttribute("position", new THREE.BufferAttribute(p, 3))
    flakeGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
  }
  geos.push(flakeGeo)
  const flakeMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uAmount: { value: 0.35 }, uScale: { value: 800 } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform vec3 uCam; uniform float uAmount; uniform float uScale;
      varying float vA;
      void main() {
        vec3 r = position;
        float B = 26.0;
        vec3 drift = vec3(-0.9, -0.85 - r.y * 0.35, 0.35) * uTime;
        drift.x += sin(uTime * 0.6 + r.z * 30.0) * 0.4;
        vec3 p = mod(r * B + drift - uCam + B * 0.5, B) + uCam - B * 0.5;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float dz = -mv.z;
        gl_PointSize = clamp(uScale * 0.018 / dz, 1.0, 9.0);
        vA = step(r.x, uAmount) * smoothstep(0.5, 2.0, dz) * smoothstep(B * 0.5, B * 0.3, dz);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunCol; uniform float uDay; uniform float uTwi; uniform float uNight;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.15, d) * vA;
        if (a < 0.01) discard;
        vec3 c = vec3(0.75, 0.8, 0.9) * (uDay * 0.9 + uTwi * 0.3 + uNight * 0.06) + uSunCol * 0.3;
        gl_FragColor = vec4(c, a * 0.8);
      }`,
  })
  mats.push(flakeMat)
  const flakes = new THREE.Points(flakeGeo, flakeMat)
  flakes.frustumCulled = false
  scene.add(flakes)

  // ---- Camera: across the ring from the gate, on the sunset line, at eye height.
  const camXZ = at(camAz, 23)
  const camPos = new THREE.Vector3(camXZ.x, moor(camXZ.x, camXZ.y) + 1.85, camXZ.y)
  {
    // Somebody has walked in past the camera's left and on toward the gate.
    const right = new THREE.Vector2(Math.cos(GATE_AZ), Math.sin(GATE_AZ))
    const from = at(camAz, 21).addScaledVector(right, -4.2)
    pathStart.copy(from)
    pathDir.copy(at(GATE_AZ, 12).addScaledVector(right, -0.6).sub(from).normalize())
    snowMat.uniforms.uPath.value.set(pathStart.x, pathStart.y, pathDir.x, pathDir.y)
  }

  // ---- Post.
  const out = smoothOut(renderer)
  const hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) })
  const airA = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const airB = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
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
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 3.0 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const airMat = fsMat(AIR_FRAG, { ...U, tScene: { value: hdr.depthTexture }, uBack: { value: new THREE.Matrix4() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tAir: { value: airA.texture },
    tScene: { value: hdr.texture },
    tBloom: { value: bloomA.texture },
    uRes: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(0.6, 0.62, 0.68) },
    uExposure: { value: 1 },
  })

  let size: [number, number] = [0, 0]
  let shown = 0
  let lookYaw = 0
  const sway = new THREE.Vector2()

  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    out.resize(w, h)
    const s = Math.min(1, Math.sqrt(2.0e6 / (w * h)))
    const sw = Math.max(4, Math.round(w * s))
    const sh = Math.max(4, Math.round(h * s))
    hdr.setSize(sw, sh)
    airA.setSize(Math.max(2, sw >> 1), Math.max(2, sh >> 1))
    airB.setSize(Math.max(2, sw >> 1), Math.max(2, sh >> 1))
    bloomA.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    bloomB.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    finalMat.uniforms.uRes.value.set(w, h)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    flakeMat.uniforms.uScale.value = sh
    const aspect = w / h
    camera.aspect = aspect
    // Keep at least 44 degrees across, so a phone still holds the gate and the sun.
    const hHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(18)) * aspect)
    const need = THREE.MathUtils.degToRad(22)
    camera.fov = hHalf < need ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(need) / aspect)) : 36
    camera.updateProjectionMatrix()
    // On a wide screen the gate sits right of centre, leaving the lower left calm.
    const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect)
    lookYaw = aspect > 1 ? -hfov * 0.14 : 0
  }

  // ---- Time. Hours of the solar day; the day runs at a steady pace and the night quickly.
  let hour = SET_HOUR - 0.30
  let vel = 0
  let wasPressed = false
  let lastX = 0
  const sunDir = new THREE.Vector3()
  const moonDir = dirOf(11 * D2R, 214 * D2R)
  U.uMoon.value.copy(moonDir)
  const col = new THREE.Color()

  const compileFor = async (root: THREE.Object3D, cam: THREE.Camera, target: THREE.WebGLRenderTarget | null) => {
    renderer.setRenderTarget(target)
    await renderer.compileAsync(root, cam)
  }

  return {
    async prepare() {
      if (size[0] === 0) resize(1280, 800)
      await compileFor(scene, camera, hdr)
      const post = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
        const qm = new THREE.Mesh(fsQuad.geometry, mat)
        qm.frustumCulled = false
        return compileFor(qm, fsCam, rt)
      }
      await Promise.all([post(airMat, airA), post(brightMat, bloomA), post(blurMat, bloomB), post(finalMat, out.target)])
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const pace = inputs.controls.pace ?? 1
      const pressed = inputs.pressed ?? false
      const live = (inputs.pointer ?? 0) > 0.05 || pressed

      // Drag sideways to run the day: a full screen is about ten hours. Let go and it coasts.
      const el0 = sunAt(hour).el
      // It lingers while the sun stands in the gate.
      const inGate = Math.exp(-Math.pow((hour - SET_HOUR) / 0.11, 2))
      const rate = 0.075 * pace * (el0 < -0.1 ? 9 : el0 < 0 ? 2.5 : 1 - 0.7 * inGate)
      if (pressed) {
        if (!wasPressed) {
          lastX = inputs.mouse[0]
          vel = 0
        }
        const dx = inputs.mouse[0] - lastX
        lastX = inputs.mouse[0]
        const dh = dx * 10
        hour += dh
        vel = THREE.MathUtils.lerp(vel, dh / dt, 1 - Math.exp(-dt * 12))
      } else {
        vel *= Math.exp(-dt * 1.6)
        hour += (vel + rate) * dt
      }
      wasPressed = pressed
      hour = ((hour % 24) + 24) % 24

      // Sun and the colour of everything it lights.
      const { el, az } = sunAt(hour)
      dirOf(el, az, sunDir)
      const elD = el / D2R
      const day = THREE.MathUtils.smoothstep(elD, -4, 3)
      const twi = THREE.MathUtils.smoothstep(elD, -14, -3) * (1 - THREE.MathUtils.smoothstep(elD, -1, 5))
      const night = 1 - THREE.MathUtils.smoothstep(elD, -16, -6)
      // Sunlight reddens through more air near the horizon.
      const air = 1 / Math.max(Math.sin(Math.max(el, 0.004)) + 0.06, 0.07)
      const tr = (k: number) => Math.exp(-k * air)
      col.setRGB(tr(0.025), tr(0.090), tr(0.235))
      const sunUp = THREE.MathUtils.smoothstep(elD, -0.6, 1.2)
      U.uSun.value.copy(sunDir)
      U.uSunCol.value.set(col.r, col.g, col.b).multiplyScalar(sunUp)
      U.uDay.value = day
      U.uTwi.value = twi
      U.uNight.value = night
      U.uTime.value = t
      flakeMat.uniforms.uAmount.value = inputs.controls.snowfall ?? 0.35

      // The key light is the sun by day and the moon by night.
      const key = U.uKey.value.copy(sunDir).multiplyScalar(1 - night).addScaledVector(moonDir, night).normalize()
      if (key.y < 0.02) key.setY(0.02).normalize()
      const power = 4.6 * sunUp * (1 - night)
      U.uKeyCol.value.set(col.r * power + 0.075 * night, col.g * power + 0.09 * night, col.b * power + 0.125 * night)
      // Light from the sky above, from the bright horizon, and off the snow.
      const lowSun = 1 - THREE.MathUtils.smoothstep(elD, 2, 16)
      const skyK = 0.62 * day * (1 - 0.35 * lowSun) + 0.26 * twi + 0.045 * night
      U.uUp.value.set(0.40 * skyK, 0.58 * skyK, 1.02 * skyK)
      const back = power * Math.max(key.y, 0) * 0.62
      U.uDown.value.set(col.r * back + 0.46 * skyK, col.g * back + 0.54 * skyK, col.b * back + 0.74 * skyK)
      const glow = day * lowSun * 0.42 + twi * 0.20
      U.uLow.value.set(1.0 * glow, 0.56 * glow, 0.30 * glow)
      // What the sun sees of the stones.
      shadeCam.position.set(0, 2.5, 0).addScaledVector(key, 120)
      shadeCam.lookAt(0, 2.5, 0)
      shadeCam.updateMatrixWorld()
      U.uShade.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(shadeCam.projectionMatrix).multiply(shadeCam.matrixWorldInverse)
      // Exposure opens up as the light goes, like an eye.
      const target = (0.70 + 0.04 * lowSun) * day + 2.6 * twi * (1 - day) + 7 * night * (1 - twi)
      finalMat.uniforms.uExposure.value += (Math.max(target, 0.6) - finalMat.uniforms.uExposure.value) * (1 - Math.exp(-dt * 2))

      // Camera: a slow breathing sway, leaning a little toward the hand.
      const sx = live ? (inputs.mouse[0] - 0.5) * 2 : Math.sin(t * 0.07) * 0.4
      const sy = live ? (inputs.mouse[1] - 0.5) * 2 : Math.sin(t * 0.05) * 0.3
      sway.x += (sx - sway.x) * (1 - Math.exp(-dt * 0.8))
      sway.y += (sy - sway.y) * (1 - Math.exp(-dt * 0.8))
      camera.position.copy(camPos)
      camera.position.x += Math.cos(camAz) * sway.x * 0.6
      camera.position.z += Math.sin(camAz) * sway.x * 0.6
      camera.position.y += sway.y * 0.15
      const yaw = GATE_AZ + lookYaw + sway.x * 0.015
      const look = dirOf(0.4 * D2R - sway.y * 0.01, yaw)
      camera.lookAt(camera.position.clone().add(look))
      camera.updateMatrixWorld()
      U.uCam.value.copy(camera.position)

      scene.overrideMaterial = shadeMat
      for (const o of scene.children) o.visible = stones.includes(o as THREE.Mesh)
      renderer.setRenderTarget(shade)
      renderer.render(scene, shadeCam)
      scene.overrideMaterial = null
      for (const o of scene.children) o.visible = true

      renderer.setRenderTarget(hdr)
      renderer.render(scene, camera)
      airMat.uniforms.uBack.value.copy(camera.matrixWorld).multiply(camera.projectionMatrixInverse)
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
      for (const g of geos) g.dispose()
      for (const m of mats) m.dispose()
      for (const x of texs) x.dispose()
      for (const rt of [hdr, airA, airB, bloomA, bloomB, shade]) rt.dispose()
      for (const mm of [brightMat, blurMat, airMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      out.dispose()
      renderer.dispose()
    },
  }
}
