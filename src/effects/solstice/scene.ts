import * as THREE from "three"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { smoothOut } from "../three/smooth"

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

// The hour the sun stands at 2.6 degrees on the way down, and its bearing then: the gate's line.
let SET_HOUR = 15.5
for (let i = 0; i < 40; i++) {
  const e = sunAt(SET_HOUR).el - 2.6 * D2R
  SET_HOUR -= e / (sunAt(SET_HOUR + 0.01).el - sunAt(SET_HOUR).el) * 0.01
}
const GATE_AZ = sunAt(SET_HOUR).az

const NOISE_GLSL = /* glsl */ `
float sh1(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float sn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sh1(i), sh1(i + vec2(1, 0)), f.x), mix(sh1(i + vec2(0, 1)), sh1(i + vec2(1, 1)), f.x), f.y);
}
float sfbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * sn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`

// The sky, shared by the dome and by the haze on the ground so they meet at the horizon.
const SKY_GLSL = /* glsl */ `
uniform vec3 uSun; uniform vec3 uSunCol; uniform float uDay; uniform float uTwi; uniform float uNight;
vec3 skyCol(vec3 d) {
  float el = uSun.y;
  float t = max(d.y, 0.0);
  float mu = dot(d, uSun);
  vec2 dh = normalize(d.xz + 1e-5), sh = normalize(uSun.xz + 1e-5);
  float toward = dot(dh, sh) * 0.5 + 0.5;
  // Day: a pale winter blue, whiter low down.
  vec3 zen = vec3(0.025, 0.09, 0.36);
  vec3 hor = vec3(0.40, 0.52, 0.74);
  vec3 c = mix(hor, zen, pow(t, 0.24));
  // Low sun: the horizon toward the sun burns amber, the sky away from it greys to lilac.
  float low = 1.0 - smoothstep(0.02, 0.26, el);
  // Gold above the horizon toward the sun, deepening to orange right at it as the sun sinks.
  vec3 gold = mix(vec3(1.0, 0.8, 0.52), vec3(1.0, 0.6, 0.3), smoothstep(0.1, 0.0, el));
  vec3 orange = mix(vec3(1.0, 0.66, 0.38), vec3(1.0, 0.42, 0.16), smoothstep(0.08, -0.02, el));
  vec3 warm = mix(orange, gold, smoothstep(0.0, 0.12, t));
  c = mix(c, warm * 1.15, low * exp(-t * 13.0) * pow(toward, 1.6));
  c = mix(c, c * vec3(0.7, 0.8, 1.05), low * smoothstep(0.1, 0.6, t));
  c = mix(c, vec3(0.42, 0.44, 0.62), low * exp(-t * 6.0) * (1.0 - toward) * 0.5);
  // Glow round the sun.
  c += uSunCol * (pow(max(mu, 0.0), 24.0) * (0.25 + 0.3 * low) + pow(max(mu, 0.0), 5.0) * 0.12 * low + pow(max(mu, 0.0), 400.0) * 1.2);
  c *= uDay * 0.72;
  // Twilight: earth shadow and the pink belt opposite, a glow left where the sun went.
  vec3 tw = mix(vec3(0.22, 0.24, 0.40), vec3(0.04, 0.07, 0.18), pow(t, 0.5));
  tw += vec3(0.55, 0.32, 0.38) * exp(-pow((t - 0.12) / 0.07, 2.0)) * (1.0 - toward) * 0.5;
  tw += vec3(1.0, 0.45, 0.2) * exp(-t * 9.0) * pow(toward, 4.0) * 0.9;
  c += tw * uTwi;
  // Night.
  vec3 nt = mix(vec3(0.018, 0.026, 0.05), vec3(0.004, 0.007, 0.018), pow(t, 0.4));
  c += nt * uNight;
  return c;
}
`

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`
const SKY_FRAG = /* glsl */ `
${SKY_GLSL}
${NOISE_GLSL}
varying vec3 vDir;
uniform float uTime;
uniform vec3 uMoon;
void main() {
  vec3 d = normalize(vDir);
  vec3 c = skyCol(d);
  // The sun's disc, a little larger than life, darker at its rim.
  float mu = dot(d, uSun);
  float r = acos(clamp(mu, -1.0, 1.0)) / radians(0.62);
  float disc = smoothstep(1.0, 0.92, r) * (0.55 + 0.45 * sqrt(max(1.0 - r * r, 0.0)));
  c += uSunCol * disc * 14.0 * smoothstep(-0.01, 0.004, d.y);
  // The moon by night, a pale disc with faint maria and a halo.
  {
    float mm = dot(d, uMoon);
    float rr = acos(clamp(mm, -1.0, 1.0)) / radians(0.6);
    vec3 mt = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)));
    vec2 mp = vec2(dot(d - uMoon, mt), dot(d - uMoon, cross(mt, uMoon))) / radians(0.6);
    float maria = sn(mp * 2.2 + 3.0) * 0.5 + sn(mp * 5.0) * 0.25;
    c += vec3(0.85, 0.88, 0.95) * smoothstep(1.0, 0.9, rr) * (1.6 - maria * 0.9) * uNight;
    c += vec3(0.3, 0.36, 0.5) * pow(max(mm, 0.0), 2000.0) * 0.06 * uNight;
  }
  // Stars, on a grid over the sphere, twinkling a little, only well above the horizon.
  if (uNight > 0.01) {
    vec2 sp = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * 160.0;
    vec2 cell = floor(sp);
    float hs = sh1(cell);
    vec2 o = vec2(sh1(cell + 7.1), sh1(cell + 3.3)) * 0.7 + 0.15;
    float dd = length(fract(sp) - o);
    float star = smoothstep(0.12, 0.0, dd) * step(0.965, hs) * pow((hs - 0.965) / 0.035, 3.0);
    star *= 0.75 + 0.25 * sin(uTime * (2.0 + hs * 5.0) + hs * 40.0);
    c += vec3(0.9, 0.93, 1.0) * star * 3.0 * uNight * smoothstep(0.03, 0.2, d.y);
  }
  gl_FragColor = vec4(c, 1.0);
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
const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom;
uniform vec2 uRes; uniform float uTime; uniform float uFade; uniform vec3 uFadeCol; uniform float uExposure;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * 0.16;
  c = aces(c * uExposure);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.78, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.5));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

// Value noise in 3D for shaping stones on the CPU.
function hash3(x: number, y: number, z: number, s: number) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}
function vnoise3(x: number, y: number, z: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
  const fx = x - xi, fy = y - yi, fz = z - zi
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz)
  let r = 0
  for (let k = 0; k < 8; k++) {
    const dx = k & 1, dy = (k >> 1) & 1, dz = (k >> 2) & 1
    const w = (dx ? ux : 1 - ux) * (dy ? uy : 1 - uy) * (dz ? uz : 1 - uz)
    r += w * hash3(xi + dx, yi + dy, zi + dz, s)
  }
  return r
}

export default function create(canvas: HTMLCanvasElement): ThreeScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: true })
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.3, 3000)
  const geos: THREE.BufferGeometry[] = []
  const mats: THREE.Material[] = []

  let seed = 21
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

  // Shared light state for every custom shader.
  const U = {
    uSun: { value: new THREE.Vector3(0, 0.2, 1) },
    uSunCol: { value: new THREE.Vector3(1, 0.8, 0.6) },
    uDay: { value: 1 },
    uTwi: { value: 0 },
    uNight: { value: 0 },
    uTime: { value: 0 },
    uCam: { value: new THREE.Vector3() },
    uMoon: { value: new THREE.Vector3(0, 1, 0) },
  }

  // ---- The ground: a moor of low hills, a ridge to the south-west, flattened round the ring.
  const RING_R = 14
  function ground(x: number, z: number) {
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

  const SNOW_GLSL = /* glsl */ `
float drift(vec2 p) {
  // Wind ripples (sastrugi) lying across a north-easterly wind, and soft drifts.
  vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p;
  float rip = (sn(vec2(q.x * 0.35, q.y * 2.2) + sn(p * 0.3) * 2.0) * 0.012 + sn(vec2(q.x * 1.3, q.y * 5.0)) * 0.004) * smoothstep(0.3, 0.7, sn(p * 0.09));
  float dr = sn(p * 0.18) * 0.08;
  return rip + dr;
}
uniform vec4 uPath; // footprints: start xz, step direction xz
float prints(vec2 p) {
  vec2 a = uPath.xy; vec2 dir = normalize(uPath.zw); vec2 nrm = vec2(-dir.y, dir.x);
  float s = dot(p - a, dir) / 0.72;
  float best = 0.0;
  for (int k = -1; k <= 1; k++) {
    float i = floor(s) + float(k);
    if (i < 0.0 || i > 70.0) continue;
    float side = mod(i, 2.0) < 0.5 ? -1.0 : 1.0;
    // The walker wanders a little: a slow sway of the line.
    vec2 c = a + dir * (i * 0.72) + nrm * (side * 0.13 + sin(i * 0.21) * 0.6 + (sh1(vec2(i, 3.0)) - 0.5) * 0.05);
    vec2 d = p - c;
    vec2 l = vec2(dot(d, dir), dot(d, nrm));
    float e = length(l / vec2(0.15, 0.065));
    best = max(best, (1.0 - smoothstep(0.75, 1.15, e)) * (0.07 - 0.02 * smoothstep(0.3, -0.6, l.x / 0.15)));
  }
  return -best;
}
float snowH(vec2 p) { return drift(p) + prints(p); }
`

  const pathStart = new THREE.Vector2(36, -2)
  const pathDir = new THREE.Vector2(-1, -0.25).normalize()

  const snowMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 })
  mats.push(snowMat)
  snowMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { uPath: { value: new THREE.Vector4(pathStart.x, pathStart.y, pathDir.x, pathDir.y) } })
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vSW = (modelMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vSW;\nuniform vec3 uCam;\n${NOISE_GLSL}\n${SKY_GLSL}\n${SNOW_GLSL}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  vec2 sp = vSW.xz;
  float dist = length(vSW - uCam);
  // Where the snow lies thin on the far moor, dead grass and heather show through.
  float thin = smoothstep(0.5, 0.75, sfbm(sp * 0.03)) * smoothstep(50.0, 140.0, length(sp));
  vec3 snowAlb = vec3(0.8, 0.82, 0.86);
  diffuseColor.rgb = mix(snowAlb, vec3(0.22, 0.18, 0.12), thin * 0.55);`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
  {
    // Ripples and footprints bend the normal; fade them below their pixel footprint.
    float e = 0.03;
    float h0 = snowH(sp);
    vec2 g = vec2(snowH(sp + vec2(e, 0.0)) - h0, snowH(sp + vec2(0.0, e)) - h0) / e;
    float fp = fwidth(sp.x) + fwidth(sp.y);
    g *= 1.0 - smoothstep(0.08, 0.5, fp);
    vec3 wn = normalize(vec3(-g.x, 1.0, -g.y));
    vec3 vn = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
    normal = normalize(normal + vn - (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    // Pressed snow in the prints is a little greyer and bluer.
    float pr = prints(sp);
    diffuseColor.rgb *= 1.0 + pr * 2.2;
    // Glints: a few crystals per square decimetre, each tilted its own way, mirror-smooth.
    vec2 gc = floor(sp * 30.0);
    float gh = sh1(gc);
    float gfade = 1.0 - smoothstep(0.6, 1.4, fwidth(sp.x * 30.0) + fwidth(sp.y * 30.0));
    if (gh > 0.991 && gfade > 0.0) {
      vec3 tilt = vec3(sh1(gc + 1.7) - 0.5, 0.0, sh1(gc + 4.1) - 0.5) * 0.9;
      vec3 gn = normalize(vec3(0.0, 1.0, 0.0) + tilt);
      normal = normalize(mix(normal, (viewMatrix * vec4(gn, 0.0)).xyz, gfade));
      roughnessFactor = mix(roughnessFactor, 0.09, gfade);
    }
  }`
      )
      .replace(
        "#include <fog_fragment>",
        `{
    // Haze toward the horizon in the sky's own colour.
    vec3 vd = normalize(vSW - uCam);
    float f = 1.0 - exp(-dist * 0.0008);
    vec3 hz = skyCol(normalize(vec3(vd.x, 0.02, vd.z)));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, hz, f * 0.9);
  }`
      )
  }

  {
    // A grid dense under the ring and the camera, stretched out to the horizon.
    const N = 300
    const g = new THREE.PlaneGeometry(2, 2, N, N)
    g.rotateX(-Math.PI / 2)
    const pos = g.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i)
      const v = pos.getZ(i)
      const x = Math.sign(u) * Math.pow(Math.abs(u), 1.9) * 1400 + 6
      const z = Math.sign(v) * Math.pow(Math.abs(v), 1.9) * 1400 - 4
      pos.setXYZ(i, x, ground(x, z), z)
    }
    g.computeVertexNormals()
    geos.push(g)
    const land = new THREE.Mesh(g, snowMat)
    land.receiveShadow = true
    scene.add(land)
  }

  // ---- Stones: rounded, tapering, lumpy sarsens with lichen and snow on their tops.
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 })
  mats.push(stoneMat)
  stoneMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U)
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRW;\nvarying vec3 vRN;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vRW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vRN = normalize(mat3(modelMatrix) * objectNormal);")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vRW;\nvarying vec3 vRN;\nuniform vec3 uCam;\n${NOISE_GLSL}\n${SKY_GLSL}`)
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
  {
    vec3 p = vRW;
    vec3 wn = normalize(vRN);
    // Grain and pitting, on whichever plane the face mostly lies in.
    vec2 q = abs(wn.x) > abs(wn.z) ? p.zy : p.xy;
    if (abs(wn.y) > 0.7) q = p.xz;
    float g1 = sfbm(q * 3.0);
    float g2 = sn(q * 22.0);
    float pit = smoothstep(0.72, 0.85, sn(q * 9.0 + 4.0));
    vec3 base = mix(vec3(0.30, 0.29, 0.27), vec3(0.42, 0.40, 0.36), g1);
    base *= 0.9 + 0.2 * g2;
    base *= 1.0 - pit * 0.35;
    // Lichen: pale grey-green rosettes, and orange on the sunny south faces.
    float lich = smoothstep(0.58, 0.7, sfbm(q * 1.4 + 9.0));
    base = mix(base, vec3(0.52, 0.56, 0.46), lich * 0.6);
    float orange = smoothstep(0.7, 0.8, sfbm(q * 2.2 + 3.0)) * smoothstep(-0.2, 0.6, wn.z);
    base = mix(base, vec3(0.62, 0.36, 0.12), orange * 0.55);
    // Streaks where water runs down from the top.
    base *= 1.0 - 0.15 * smoothstep(0.5, 0.9, sn(vec2(q.x * 6.0, q.y * 0.4)));
    // Snow lodged on the tops and ledges, and a little blown onto the windward face.
    float snow = smoothstep(0.45, 0.75, wn.y + (sfbm(q * 2.5) - 0.5) * 0.5);
    // Damp dark band where the snow meets the foot.
    float foot = smoothstep(0.9, 0.0, p.y - ${ground(0, 0).toFixed(2)} + 0.3 * sn(q * 2.0));
    base *= 1.0 - foot * 0.35;
    diffuseColor.rgb = mix(base, vec3(0.86, 0.88, 0.92), snow);
    roughnessFactor = mix(0.92, 0.8, snow);
    // Bump from the grain, faded with distance.
    float fade = 1.0 - smoothstep(0.02, 0.12, fwidth(q.x * 3.0));
    vec3 bump = vec3(sn(q * 22.0 + 1.3) - 0.5, sn(q * 22.0 + 7.7) - 0.5, sn(q * 6.0) - 0.5) * 0.35 * fade * (1.0 - snow);
    normal = normalize(normal + (viewMatrix * vec4(bump, 0.0)).xyz);
  }`
      )
      .replace(
        "#include <fog_fragment>",
        `{
    float dist = length(vRW - uCam);
    vec3 vd = normalize(vRW - uCam);
    float f = 1.0 - exp(-dist * 0.0008);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, skyCol(normalize(vec3(vd.x, 0.02, vd.z))), f * 0.9);
  }`
      )
  }

  function stoneGeo(w: number, h: number, d: number, s: number, opts: { taper?: number; lump?: number; slab?: boolean } = {}) {
    const g = new THREE.BoxGeometry(2, 2, 2, 8, 16, 6)
    const pos = g.attributes.position as THREE.BufferAttribute
    const taper = opts.taper ?? 0.25
    const lump = opts.lump ?? 1
    const v = new THREE.Vector3()
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i)
      // Superellipsoid: a box with well-rounded edges.
      const n = 5.0
      const s4 = Math.pow(Math.pow(Math.abs(v.x), n) + Math.pow(Math.abs(v.y), n) + Math.pow(Math.abs(v.z), n), 1 / n)
      v.divideScalar(s4)
      const y01 = (v.y + 1) / 2
      let x = (v.x * w) / 2
      let z = (v.z * d) / 2
      let y = (v.y * h) / 2
      // Narrower toward the top, one shoulder lower than the other.
      const tp = 1 - taper * y01 * y01
      x *= tp
      z *= tp * (1 - 0.1 * y01)
      if (!opts.slab) y -= Math.max(0, v.x) * y01 * y01 * h * 0.08 * (hash3(s, 1, 2, 3) > 0.5 ? 1 : -1)
      // Weathering: broad bulges and small lumps along the surface.
      const nx = x * 0.9, ny = y * 0.9, nz = z * 0.9
      const big = (vnoise3(nx * 0.5, ny * 0.5, nz * 0.5, s) - 0.5) * 0.6
      const small = (vnoise3(nx * 2.4, ny * 2.4, nz * 2.4, s + 9) - 0.5) * 0.16 + (vnoise3(nx * 6, ny * 6, nz * 6, s + 3) - 0.5) * 0.05
      const k = 1 + (big + small) * lump / Math.max(1, Math.min(w, d))
      x *= k
      z *= k
      y += (big + small) * 0.25 * (v.y > 0.8 ? 1 : 0)
      pos.setXYZ(i, x, y, z)
    }
    g.computeVertexNormals()
    geos.push(g)
    return g
  }

  // Low mounds of drifted snow round each foot, so the stones sit in the snow.
  const moundGeo = new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2)
  geos.push(moundGeo)
  const stones: THREE.Mesh[] = []
  function placeStone(g: THREE.BufferGeometry, x: number, z: number, yaw: number, lean: number, w: number, d: number, sink = 0.35) {
    const m = new THREE.Mesh(g, stoneMat)
    m.position.set(x, ground(x, z) - sink, z)
    m.rotation.set(lean * (rnd() - 0.5), yaw, lean * (rnd() - 0.5), "YXZ")
    m.castShadow = true
    m.receiveShadow = true
    scene.add(m)
    stones.push(m)
    const mound = new THREE.Mesh(moundGeo, snowMat)
    mound.position.set(x, ground(x, z) - 0.05, z)
    mound.scale.set(w * 0.9 + 0.6, 0.12 + rnd() * 0.08, d * 0.9 + 0.6)
    mound.rotation.y = yaw
    mound.receiveShadow = true
    scene.add(mound)
    return m
  }

  // Bearing from the centre: azimuth to (x, z).
  const at = (az: number, r: number) => new THREE.Vector2(Math.sin(az) * r, -Math.cos(az) * r)

  // The gate: two tall uprights a metre apart across the sunset line, with a lintel.
  {
    const g = at(GATE_AZ, RING_R + 0.6)
    const across = new THREE.Vector2(Math.cos(GATE_AZ), Math.sin(GATE_AZ)) // perpendicular to the bearing
    const yaw = -GATE_AZ
    const H = 5.4
    for (const s of [-1, 1]) {
      const p = g.clone().addScaledVector(across, s * 1.55)
      const geo = stoneGeo(2.0, H + 0.4, 1.15, 40 + s, { taper: 0.08, lump: 0.7 })
      const m = placeStone(geo, p.x, p.y, yaw, 0.0, 2.0, 1.15, 0.4)
      m.position.y += (H + 0.4) / 2
    }
    const lintel = stoneGeo(4.9, 0.85, 1.2, 77, { taper: 0.0, lump: 0.5, slab: true })
    const m = new THREE.Mesh(lintel, stoneMat)
    const base = ground(g.x, g.y) + H
    m.position.set(g.x, base + 0.38, g.y)
    m.rotation.set(0, yaw, 0.015)
    m.castShadow = true
    m.receiveShadow = true
    scene.add(m)
    stones.push(m)
  }

  // The ring: twenty-two places, some stones standing, a few fallen or broken, a gap where the path comes in.
  {
    const N = 22
    const camAz = GATE_AZ + Math.PI
    for (let i = 0; i < N; i++) {
      const a = GATE_AZ + ((i + 0.5) / N) * Math.PI * 2
      const da = Math.atan2(Math.sin(a - GATE_AZ), Math.cos(a - GATE_AZ))
      if (Math.abs(da) < 0.24) continue // the gate's place
      const dc = Math.atan2(Math.sin(a - camAz), Math.cos(a - camAz))
      if (Math.abs(dc) < 0.2) continue // the entrance facing the camera
      const p = at(a + (rnd() - 0.5) * 0.04, RING_R + (rnd() - 0.5) * 0.6)
      const kind = rnd()
      const w = 1.6 + rnd() * 1.0
      const d = 0.9 + rnd() * 0.5
      const yaw = -a + (rnd() - 0.5) * 0.3
      if (kind < 0.12) {
        // Fallen: lying on its side, half buried in snow.
        const len = 3.2 + rnd()
        const geo = stoneGeo(len, d, w, 100 + i, { taper: 0.15, lump: 1.1, slab: true })
        const m = placeStone(geo, p.x, p.y, yaw + Math.PI / 2 + (rnd() - 0.5) * 0.6, 0.06, len, w, 0.25)
        m.position.y += d * 0.3
      } else if (kind < 0.24) {
        // A broken stump.
        const hh = 1.0 + rnd() * 0.8
        const geo = stoneGeo(w, hh, d, 100 + i, { taper: 0.05, lump: 1.4 })
        const m = placeStone(geo, p.x, p.y, yaw, 0.1, w, d)
        m.position.y += hh / 2
      } else {
        const hh = 2.9 + rnd() * 1.5
        const geo = stoneGeo(w, hh, d, 100 + i, { taper: 0.32, lump: 1.3 })
        const m = placeStone(geo, p.x, p.y, yaw, 0.12, w, d)
        m.position.y += hh / 2
      }
    }
    // The altar: a long flat stone lying across the middle.
    {
      const geo = stoneGeo(3.6, 0.7, 1.1, 300, { taper: 0.0, lump: 0.8, slab: true })
      const m = placeStone(geo, 0.6, 0.4, -GATE_AZ + Math.PI / 2 + 0.25, 0.04, 3.6, 1.1, 0.3)
      m.position.y += 0.35
    }
    // An outlier in the foreground, off the line, leaning.
    {
      const p = at(camAz + 0.42, 27)
      const geo = stoneGeo(1.9, 3.0, 1.3, 400, { taper: 0.35, lump: 1.3 })
      const m = placeStone(geo, p.x, p.y, -camAz + 0.7, 0.0, 1.9, 1.3)
      m.position.y += 1.5
      m.rotation.z = 0.16
    }
  }

  // ---- Dry grass and rushes poking through the snow in clumps.
  {
    const blade = new THREE.BufferGeometry()
    const verts: number[] = []
    const B = 9
    for (let b = 0; b < B; b++) {
      const a = (b / B) * Math.PI * 2 + rnd()
      const hgt = 0.25 + rnd() * 0.35
      const lean = 0.08 + rnd() * 0.18
      const ox = Math.cos(a) * 0.04
      const oz = Math.sin(a) * 0.04
      const wdt = 0.012
      const tx = ox + Math.cos(a) * lean
      const tz = oz + Math.sin(a) * lean
      const px = -Math.sin(a) * wdt
      const pz = Math.cos(a) * wdt
      verts.push(ox - px, 0, oz - pz, ox + px, 0, oz + pz, tx, hgt, tz)
    }
    blade.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3))
    blade.computeVertexNormals()
    geos.push(blade)
    const grassMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.34, 0.27, 0.15), roughness: 0.9, side: THREE.DoubleSide })
    mats.push(grassMat)
    const COUNT = 7000
    const grass = new THREE.InstancedMesh(blade, grassMat, COUNT)
    const m4 = new THREE.Matrix4()
    const qq = new THREE.Quaternion()
    const sc = new THREE.Vector3()
    let n = 0
    for (let tries = 0; tries < 40000 && n < COUNT; tries++) {
      const cx = (rnd() - 0.5) * 200 + 10
      const cz = (rnd() - 0.5) * 200
      if (Math.hypot(cx, cz) < 3) continue
      // Clumps: a coarse noise picks the patches; each patch is a knot of tufts.
      const c = vnoise3(cx * 0.06, 0, cz * 0.06, 5) * 0.7 + vnoise3(cx * 0.25, 0, cz * 0.25, 6) * 0.3
      if (c < 0.5) continue
      const k = 3 + Math.floor(rnd() * 8)
      for (let j = 0; j < k && n < COUNT; j++) {
        const x = cx + (rnd() - 0.5) * 0.9
        const z = cz + (rnd() - 0.5) * 0.9
        const sc0 = 0.6 + rnd() * 0.8
        qq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28)
        m4.compose(new THREE.Vector3(x, ground(x, z) - 0.06, z), qq, sc.set(sc0, sc0 * (0.6 + rnd() * 0.7), sc0))
        grass.setMatrixAt(n++, m4)
      }
    }
    grass.count = n
    grass.receiveShadow = true
    scene.add(grass)
  }

  // ---- Copses of bare trees on the far hills, dark against the snow.
  {
    const crown = new THREE.IcosahedronGeometry(1, 2)
    {
      const pos = crown.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
        const k = 0.8 + vnoise3(x * 2.5, y * 2.5, z * 2.5, 8) * 0.45
        pos.setXYZ(i, x * k, Math.max(y, -0.35) * k, z * k)
      }
      crown.computeVertexNormals()
    }
    geos.push(crown)
    const treeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.07, 0.065, 0.065), roughness: 1 })
    treeMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U)
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vTW;")
        .replace("#include <project_vertex>", "#include <project_vertex>\n  vTW = (modelMatrix * vec4(transformed, 1.0)).xyz;")
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>\nvarying vec3 vTW;\nuniform vec3 uCam;\n${SKY_GLSL}`)
        .replace(
          "#include <fog_fragment>",
          `{
    float dist = length(vTW - uCam);
    vec3 vd = normalize(vTW - uCam);
    float f = 1.0 - exp(-dist * 0.0022);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, skyCol(normalize(vec3(vd.x, 0.05, vd.z))) * 0.85, f * 0.85);
  }`
        )
    }
    mats.push(treeMat)
    const COUNT = 260
    const trees = new THREE.InstancedMesh(crown, treeMat, COUNT)
    const m4 = new THREE.Matrix4()
    const qq = new THREE.Quaternion()
    let n = 0
    for (let c = 0; c < 16 && n < COUNT; c++) {
      // Each copse sits on a bearing across the far side, 300 to 900 m out.
      let a = GATE_AZ + (rnd() - 0.5) * 2.6
      // Keep the sunset line clear.
      if (Math.abs(a - GATE_AZ) < 0.12) a += Math.sign(a - GATE_AZ || 1) * 0.12
      const r = 320 + rnd() * 560
      const cx = Math.sin(a) * r
      const cz = -Math.cos(a) * r
      const k = 6 + Math.floor(rnd() * 18)
      for (let i = 0; i < k && n < COUNT; i++) {
        const x = cx + (rnd() - 0.5) * 70
        const z = cz + (rnd() - 0.5) * 40
        const hgt = 7 + rnd() * 8
        const wid = hgt * (0.45 + rnd() * 0.25)
        qq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28)
        m4.compose(new THREE.Vector3(x, ground(x, z) + hgt * 0.55, z), qq, new THREE.Vector3(wid, hgt * 0.6, wid))
        trees.setMatrixAt(n++, m4)
      }
    }
    trees.count = n
    scene.add(trees)
  }

  // ---- Sky dome.
  const skyMat = new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: U, side: THREE.BackSide, depthWrite: false })
  mats.push(skyMat)
  const skyGeo = new THREE.SphereGeometry(2000, 48, 24)
  geos.push(skyGeo)
  const sky = new THREE.Mesh(skyGeo, skyMat)
  sky.frustumCulled = false
  sky.renderOrder = -1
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

  // ---- Light: the sun (or the moon by night), the sky, and the light thrown back by the snow.
  const sun = new THREE.DirectionalLight(0xffffff, 3)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  {
    const sc = sun.shadow.camera
    sc.left = -70
    sc.right = 70
    sc.top = 70
    sc.bottom = -70
    sc.near = 1
    sc.far = 500
  }
  sun.shadow.bias = -0.0003
  sun.shadow.normalBias = 0.12
  sun.target.position.set(8, 0, -6)
  scene.add(sun, sun.target)
  const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1)
  scene.add(hemi)

  // ---- Camera: across the ring from the gate, on the sunset line, a little above the snow.
  const camAz = GATE_AZ + Math.PI
  const camXZ = at(camAz, 36)
  const camPos = new THREE.Vector3(camXZ.x, ground(camXZ.x, camXZ.y) + 2.3, camXZ.y)
  pathStart.set(camXZ.x + 3, camXZ.y - 1)
  pathDir.set(-Math.sin(camAz) + 0.15, Math.cos(camAz) + 0.1).normalize()

  // ---- Post.
  const out = smoothOut(renderer)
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
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 3.0 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = fsMat(FINAL_FRAG, {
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
  let hour = SET_HOUR - 0.75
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
      await Promise.all([post(brightMat, bloomA), post(blurMat, bloomB), post(finalMat, out.target)])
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
      const rate = 0.075 * pace * (el0 < -0.1 ? 9 : el0 < 0 ? 2.5 : 1)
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
      col.setRGB(tr(0.03), tr(0.08), tr(0.19))
      const sunUp = THREE.MathUtils.smoothstep(elD, -0.6, 1.2)
      U.uSun.value.copy(sunDir)
      U.uSunCol.value.set(col.r, col.g, col.b).multiplyScalar(sunUp)
      U.uDay.value = day
      U.uTwi.value = twi
      U.uNight.value = night
      U.uTime.value = t
      flakeMat.uniforms.uAmount.value = inputs.controls.snowfall ?? 0.35

      // The key light follows the sun by day and the moon by night.
      const moonW = night
      const ld = sunDir.clone().multiplyScalar(1 - moonW).addScaledVector(moonDir, moonW).normalize()
      if (ld.y < 0.02) ld.y = 0.02
      sun.position.copy(sun.target.position).addScaledVector(ld.normalize(), 200)
      sun.color.setRGB(col.r * (1 - moonW) + 0.55 * moonW, col.g * (1 - moonW) + 0.65 * moonW, col.b * (1 - moonW) + 0.9 * moonW)
      sun.intensity = 3.4 * sunUp * (1 - moonW) + 0.12 * moonW
      // Sky light from above, and the snow throwing back what falls on it.
      const skyK = 0.9 * day + 0.25 * twi + 0.05 * night
      hemi.color.setRGB(0.42 * skyK, 0.55 * skyK, 0.85 * skyK)
      const bounce = 0.55 * (sun.intensity * Math.max(ld.y, 0) * 0.6) + skyK * 0.4
      hemi.groundColor.setRGB(0.6 * bounce + col.r * 0.05, 0.62 * bounce, 0.68 * bounce)
      hemi.intensity = 1.0
      // Exposure opens up as the light goes, like an eye.
      const lowSun = 1 - THREE.MathUtils.smoothstep(elD, 2, 16)
      const target = (0.9 + 0.25 * lowSun) * day + 2.6 * twi * (1 - day) + 7 * night * (1 - twi)
      finalMat.uniforms.uExposure.value += (Math.max(target, 0.9) - finalMat.uniforms.uExposure.value) * (1 - Math.exp(-dt * 2))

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
      const look = dirOf(-3.2 * D2R - sway.y * 0.01, yaw)
      camera.lookAt(camera.position.clone().add(look))
      camera.updateMatrixWorld()
      U.uCam.value.copy(camera.position)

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
      finalMat.uniforms.uFade.value = THREE.MathUtils.smoothstep(shown, 0.02, 0.6)
      finalMat.uniforms.uTime.value = t
      pass(finalMat, out.target)
      out.draw()
    },
    dispose() {
      for (const g of geos) g.dispose()
      for (const m of mats) m.dispose()
      for (const rt of [hdr, bloomA, bloomB]) rt.dispose()
      for (const mm of [brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      out.dispose()
      renderer.dispose()
    },
  }
}
