import * as THREE from "three"

/**
 * Everything that burns. A star's whole path follows from the moment it was
 * lit, so the graphics card works all of it out and nothing is moved by hand.
 */
export const SLOTS = 14
const STARS = 230, GLITTER = 620, PUFFS = 11, TRAIL = 9000, CUTS = 12
export type Rgb = readonly [number, number, number]

export interface Shell {
  /** Metres a second when it opens, the drag, seconds a star burns, seconds its tail lasts, and its width. */
  speed: number
  drag: number
  life: number
  tail: number
  width: number
  stars: number
  /** Of its glitter, how much. */
  glitter: number
  /** Outer colour, what that turns into, and the heart. */
  ink: readonly [Rgb, Rgb, Rgb]
  /** 0 the tail keeps its star's colour, 1 it is charcoal. */
  coal: number
  shape: "ball" | "ring" | "palm" | "crown"
  heart: number
  bright: number
}

const PATH = /* glsl */ `
uniform vec4 uBurst[${SLOTS}]; uniform vec4 uMove[${SLOTS}]; uniform vec4 uKind[${SLOTS}]; uniform vec4 uInk[${SLOTS * 3}];
uniform mat4 uVP; uniform vec3 uEye; uniform vec2 uRes;
const vec3 WIND = vec3(2.6, 0.0, -0.8);
vec3 path(int s, vec4 dir, float t) {
  float k = uMove[s].w, e = (1.0 - exp(-k * t)) / k;
  return uBurst[s].xyz + (dir.xyz * uKind[s].x * dir.w + uMove[s].xyz) * e + (vec3(0.0, -9.8 / k, 0.0) + WIND) * (t - e);
}
float hash(float n) { return fract(sin(n * 78.233) * 43758.5453); }
`
/** Behind a house is behind a house. */
const HIDE = /* glsl */ `uniform sampler2D tA, tN; uniform vec2 uPx; varying float vFar;
bool hidden() { vec2 uv = gl_FragCoord.xy * uPx; float a = texture2D(tA, uv).a; return a > 0.5 && vFar > texture2D(tN, uv).a / a; }
`
const STAR_VERT = /* glsl */ `${PATH} attribute vec4 aDir; attribute vec4 aMix; varying vec3 vC, vHot; varying float vX, vFar, vL, vOld, vAt, vT;
void main() {
  int s = int(aMix.w); float age = uBurst[s].w, life = uKind[s].y * aMix.x, tail = min(uKind[s].z, age * mix(0.42, 0.85, uInk[s * 3 + 2].w) + 0.015), at = position.y, t = age - at * tail;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = vHot = vec3(0.0); vX = position.x; vFar = vL = vOld = vT = 0.0; vAt = at;
  if (age < 0.0 || dir_off(aDir) || age - tail > life) return;
  t = clamp(t, 0.0, life); vT = t * 26.0 + aMix.z * 40.0;
  vec3 p = path(s, aDir, t), q = path(s, aDir, max(t - 0.03, 0.0) - 0.001);
  vec4 a = uVP * vec4(p, 1.0), b = uVP * vec4(q, 1.0);
  vec2 along = (a.xy / a.w - b.xy / b.w) * uRes; float l = length(along);
  along = l > 1e-4 ? along / l : vec2(0.0, 1.0);
  float wide = uKind[s].w * 1.9 * abs(uVP[1][1]) * 0.5 * uRes.y / a.w, w = max(wide, 1.9), burnt = age / life;
  // The end of the strip reaches past the star, so its head is round.
  vec4 z = uVP * vec4(path(s, aDir, min(age, life)), 1.0); vL = length((a.xy / a.w - z.xy / z.w) * uRes) * 0.5 / w - (at < 0.001 ? 1.0 : 0.0); vOld = burnt;
  vec2 o = vec2(-along.y, along.x) * position.x * w + along * (at < 0.001 ? w * 1.0 : 0.0);
  gl_Position = vec4(a.xy + o / uRes * 2.0 * a.w, 0.0, a.w);
  vFar = length(p - uEye);
  vec3 one = uInk[s * 3].rgb, two = uInk[s * 3 + 1].rgb, core = uInk[s * 3 + 2].rgb;
  vec3 c = aMix.y > 0.5 ? core : mix(one, two, smoothstep(0.42, 0.56, burnt + (aMix.z - 0.5) * 0.08));
  float coal = uInk[s * 3 + 2].w;
  c = mix(c, vec3(1.0, 0.43, 0.10) * (0.5 + 0.2 * dot(c, vec3(0.33))), coal * smoothstep(0.02, 0.22, at));
  float on = (1.0 - smoothstep(0.62, 1.0, burnt)) * pow(1.0 - at, mix(1.5, 0.9, coal));
  on *= age - at * tail > life ? 0.0 : 1.0;
  on *= mix(1.0, 0.35 + 1.0 * step(0.42, hash(aMix.z * 91.0 + floor(age * 17.0 + aMix.z * 9.0))), smoothstep(0.55, 0.8, burnt));
  c = mix(c, vec3(1.0, 0.86, 0.66) * 2.2, exp(-age * 12.0) * 0.8);
  // The last of a star is an ember.
  c = mix(c, vec3(1.0, 0.34, 0.08) * 0.7, smoothstep(0.62, 0.98, burnt) * 0.7);
  vC = c * on * uInk[s * 3].w * min(1.0, wide / w * 1.5);
  vHot = age > life ? vec3(0.0) : (c * 0.7 + 0.42) * uInk[s * 3].w * (1.0 - smoothstep(0.5, 1.0, burnt)) * min(1.0, wide / w * 1.5) * (0.55 + 0.75 * hash(aMix.z * 31.0));
}`
const STAR_FRAG = /* glsl */ `${HIDE} varying vec3 vC, vHot; varying float vX, vL, vOld, vAt, vT;
float grain(float x) { float i = floor(x), f = fract(x); return mix(fract(sin(i * 12.9) * 4375.5), fract(sin((i + 1.0) * 12.9) * 4375.5), f * f * (3.0 - 2.0 * f)); }
void main() {
  if (hidden()) discard;
  // A thread of light, and at its end a bead that is nearly white.
  float line = exp(-vX * vX * mix(7.0, 46.0, sqrt(max(vAt, 0.0)))) * (1.0 - vX * vX) * smoothstep(-0.9, 0.3, vL), bead = exp(-(vX * vX + vL * vL * 0.6) * 17.0), halo = exp(-(vX * vX + vL * vL) * 2.4) * (1.0 - vX * vX);
  // Behind it hang the grains it shed, each where it was shed.
  line *= mix(1.0, 0.12 + 2.1 * grain(vT) * grain(vT * 2.7), smoothstep(0.03, 0.45, vAt + vOld * 0.25));
  gl_FragColor = vec4(vC * (line * (1.25 - 0.45 * exp(-vOld * 9.0)) + halo * 0.09) + vHot * bead * 2.0, 0.0);
}`

const GLIT_VERT = /* glsl */ `${PATH} attribute vec4 aDir; attribute vec4 aMix; varying vec3 vC; varying float vFar;
void main() {
  // aMix: when along its star's life it falls off, its own life, a seed, the slot.
  int s = int(aMix.w); float age = uBurst[s].w, life = uKind[s].y, born = aMix.x * life, t = age - born, own = aMix.y;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; vC = vec3(0.0); vFar = 0.0;
  float much = uInk[s * 3 + 1].w;
  if (age < 0.0 || t < 0.0 || t > own || hash(aMix.z * 13.0) > much) return;
  vec3 p = path(s, aDir, born), v = (path(s, aDir, born + 0.02) - p) * 50.0;
  float e = (1.0 - exp(-3.2 * t)) / 3.2;
  p += (v * 0.35 + (vec3(hash(aMix.z), hash(aMix.z + 0.3), hash(aMix.z + 0.7)) - 0.5) * 9.0) * e + (WIND + vec3(0.0, -3.4, 0.0)) * (t - e);
  vec4 a = uVP * vec4(p, 1.0); gl_Position = vec4(a.xy, 0.0, a.w); vFar = length(p - uEye);
  float size = 0.26 * abs(uVP[1][1]) * 0.5 * uRes.y / a.w; gl_PointSize = max(size, 1.35);
  float wink = step(0.55, hash(aMix.z * 7.0 + floor(age * 22.0 + aMix.z * 5.0))), left = 1.0 - t / own;
  vC = mix(vec3(1.0, 0.50, 0.15), uInk[s * 3 + 2].rgb, 0.35) * (0.25 + 1.5 * wink) * left * uInk[s * 3].w * 0.55 * min(1.0, size * size / 1.82);
}`
const DOT_FRAG = /* glsl */ `${HIDE} varying vec3 vC;
void main() { if (hidden()) discard; vec2 q = gl_PointCoord * 2.0 - 1.0; gl_FragColor = vec4(vC * max(0.0, 1.0 - dot(q, q)) * 1.6, 0.0); }`

/** What a climbing shell leaves behind. Written one by one as it goes. */
const TRAIL_VERT = /* glsl */ `uniform mat4 uVP; uniform vec3 uEye; uniform vec2 uRes; uniform float uNow;
attribute vec4 aAt; attribute vec4 aGo; attribute vec4 aInk; varying vec3 vC; varying float vFar;
float hash(float n) { return fract(sin(n * 78.233) * 43758.5453); }
void main() {
  float t = uNow - aAt.w; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; vC = vec3(0.0); vFar = 0.0;
  if (t < 0.0 || t > aGo.w) return;
  float e = (1.0 - exp(-2.6 * t)) / 2.6;
  vec3 p = aAt.xyz + aGo.xyz * e + vec3(1.6, -4.4, -0.5) * (t - e);
  vec4 a = uVP * vec4(p, 1.0); gl_Position = vec4(a.xy, 0.0, a.w); vFar = length(p - uEye);
  float size = aInk.w * abs(uVP[1][1]) * 0.5 * uRes.y / a.w, left = 1.0 - t / aGo.w; gl_PointSize = max(size, 1.35);
  float wink = 0.45 + 1.1 * step(0.5, hash(fract(aAt.w * 31.7) * 57.0 + floor(uNow * 20.0)));
  vC = mix(vec3(1.0, 0.30, 0.05), aInk.rgb, left) * left * left * wink * min(1.0, size * size / 1.82);
}`

const SMOKE_VERT = /* glsl */ `${PATH} uniform vec4 uAt[6]; uniform vec3 uGlow[6]; attribute vec4 aDir; attribute vec4 aMix;
varying vec2 vQ; varying vec4 vS; varying vec3 vLit, vAim; varying float vFar;
void main() {
  int s = int(aMix.w); float age = uBurst[s].w; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = position.xy; vS = vec4(0.0); vLit = vAim = vec3(0.0); vFar = 0.0;
  if (age < 0.05 || age > 9.0) return;
  float reach = uKind[s].x / uMove[s].w * 0.72, open = 1.0 - exp(-age * 2.4), r = reach * (0.34 + 0.12 * aMix.x) * open + 1.4 * age;
  vec3 c = uBurst[s].xyz + aDir.xyz * aDir.w * reach * open + uMove[s].xyz * 0.3 * open + WIND * age * (0.8 + 0.5 * aMix.y) + vec3(0.0, -0.8 * age, -6.0);
  vec4 a = uVP * vec4(c, 1.0); vec2 q = position.xy * r;
  gl_Position = vec4(a.xy + vec2(uVP[1][1] * uRes.y / uRes.x, uVP[1][1]) * q, 0.0, a.w);
  vFar = length(c - uEye);
  float thick = smoothstep(0.05, 0.6, age) * pow(1.0 - age / 9.0, 2.6);
  vec3 lit = mix(vec3(0.045, 0.080, 0.125), vec3(0.200, 0.165, 0.185), (1.0 - smoothstep(-90.0, 20.0, c.x)) * (1.0 - smoothstep(30.0, 110.0, c.y))), aim = vec3(0.0, 0.2, 0.0);
  for (int i = 0; i < 6; i++) { vec3 l = uAt[i].xyz - c; float d2 = dot(l, l); vec3 g = uGlow[i] / (d2 + 2200.0); lit += g * 0.26; aim += normalize(l) * dot(g, vec3(0.33)); }
  vS = vec4(aMix.xy * 7.0, thick * 0.17, age); vLit = lit; vAim = aim / (length(aim) + 0.05);
}`
const SMOKE_FRAG = /* glsl */ `uniform sampler2D tWave; varying vec2 vQ; varying vec4 vS; varying vec3 vLit, vAim;
void main() {
  float d = dot(vQ, vQ); if (d > 1.0) discard;
  vec2 p = vQ * 0.16 + vS.xy; vec2 curl = (texture2D(tWave, p * 0.8 + vS.w * 0.01).xy - 0.5) * 0.10; p += curl; float n = texture2D(tWave, p + vS.w * 0.006).w * 0.5 + texture2D(tWave, p * 2.9 - vS.w * 0.012 + curl).w * 0.32 + texture2D(tWave, p * 7.3 + curl * 3.0).w * 0.18;
  float body = smoothstep(0.40, 0.66, n + 0.30 * (1.0 - d) - 0.12) * (1.0 - d);
  vec3 up = vec3(vQ, sqrt(1.0 - d)); float turn = 0.42 + 0.72 * dot(up, vAim) + (n - 0.5) * 1.5;
  float a = body * vS.z; gl_FragColor = vec4(vLit * max(turn, 0.12) * a, a);
}`

export function createShells(random: () => number, wave: THREE.Texture, shared: { uAt: { value: THREE.Vector4[] }; uGlow: { value: THREE.Vector3[] } }) {
  const four = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)
  const burst = Array.from({ length: SLOTS }, () => new THREE.Vector4(0, 0, 0, -1)), move = Array.from({ length: SLOTS }, () => new THREE.Vector4(0, 0, 0, 1))
  const kind = Array.from({ length: SLOTS }, () => new THREE.Vector4(1, 1, 1, 1)), ink = Array.from({ length: SLOTS * 3 }, () => new THREE.Vector4())
  const uNow = { value: 0 }
  const on = { uBurst: { value: burst }, uMove: { value: move }, uKind: { value: kind }, uInk: { value: ink }, uNow, tWave: { value: wave }, ...shared }

  const strip = new THREE.InstancedBufferGeometry()
  {
    const p: number[] = [], i: number[] = []
    for (let c = 0; c <= CUTS; c++) p.push(-1, Math.pow(c / CUTS, 1.4), 0, 1, Math.pow(c / CUTS, 1.4), 0)
    for (let c = 0; c < CUTS; c++) i.push(c * 2, c * 2 + 1, c * 2 + 2, c * 2 + 1, c * 2 + 3, c * 2 + 2)
    strip.setAttribute("position", new THREE.Float32BufferAttribute(p, 3))
    strip.setIndex(i)
    strip.instanceCount = SLOTS * STARS
  }
  const starDir = four(SLOTS * STARS), starMix = four(SLOTS * STARS)
  strip.setAttribute("aDir", starDir)
  strip.setAttribute("aMix", starMix)
  const points = (n: number) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    return g
  }
  const plain = (n: number) => new THREE.BufferAttribute(new Float32Array(n * 4), 4)
  const glit = points(SLOTS * GLITTER), glitDir = plain(SLOTS * GLITTER), glitMix = plain(SLOTS * GLITTER)
  glit.setAttribute("aDir", glitDir)
  glit.setAttribute("aMix", glitMix)
  const trail = points(TRAIL), [tAt, tGo, tInk] = [plain(TRAIL), plain(TRAIL), plain(TRAIL)]
  tAt.array.fill(-99)
  trail.setAttribute("aAt", tAt)
  trail.setAttribute("aGo", tGo)
  trail.setAttribute("aInk", tInk)
  const puffs = new THREE.InstancedBufferGeometry()
  puffs.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  puffs.setIndex([0, 1, 2, 0, 2, 3])
  puffs.instanceCount = SLOTS * PUFFS
  const puffDir = four(SLOTS * PUFFS), puffMix = four(SLOTS * PUFFS)
  puffs.setAttribute("aDir", puffDir)
  puffs.setAttribute("aMix", puffMix)

  const changed = (a: THREE.BufferAttribute, slot: number, n: number) => {
    a.addUpdateRange(slot * n * 4, n * 4)
    a.needsUpdate = true
  }
  const ages = new Float32Array(SLOTS).fill(-1)
  let next = 0, wrote = 0

  const material = (vertexShader: string, fragmentShader: string, u: Record<string, THREE.IUniform>, over = false) =>
    new THREE.ShaderMaterial({
      vertexShader: vertexShader.replace("dir_off(aDir)", "aDir.w <= 0.0"),
      fragmentShader,
      uniforms: { ...on, ...u },
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: over ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor,
    })

  return {
    /** The same fire, drawn for one view. */
    drawn(u: Record<string, THREE.IUniform>) {
      const uRes = { value: new THREE.Vector2(1, 1) }, all = { ...u, uRes }
      const fire = new THREE.Scene(), smoke = new THREE.Scene()
      const mats = [material(STAR_VERT, STAR_FRAG, all), material(GLIT_VERT, DOT_FRAG, all), material(TRAIL_VERT, DOT_FRAG, all), material(SMOKE_VERT, SMOKE_FRAG, all, true)]
      const things = [new THREE.Mesh(strip, mats[0]), new THREE.Points(glit, mats[1]), new THREE.Points(trail, mats[2]), new THREE.Mesh(puffs, mats[3])]
      things.forEach((o, i) => {
        o.frustumCulled = false
        ;(i < 3 ? fire : smoke).add(o)
      })
      return { fire, smoke, uRes, mats }
    },
    open(s: Shell, at: THREE.Vector3, go: THREE.Vector3, size: number) {
      const slot = next
      next = (next + 1) % SLOTS
      ages[slot] = 0
      burst[slot].set(at.x, at.y, at.z, 0)
      move[slot].set(go.x, go.y, go.z, s.drag)
      kind[slot].set(s.speed * size, s.life * (0.85 + 0.15 * size), s.tail, s.width)
      ink[slot * 3].set(...s.ink[0], s.bright)
      ink[slot * 3 + 1].set(...s.ink[1], s.glitter)
      ink[slot * 3 + 2].set(...s.ink[2], s.coal)
      const d = starDir.array as Float32Array, m = starMix.array as Float32Array, turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(random() * 6.3, random() * 6.3, random() * 6.3))
      const lean = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.9 + random() * 0.5, 0, (random() - 0.5) * 1.6)), v = new THREE.Vector3()
      const dirs: number[][] = []
      for (let i = 0; i < STARS; i++) {
        const k = (slot * STARS + i) * 4, used = i < s.stars
        let fast = 0.86 + 0.2 * random() ** 0.6, heart = 0
        if (s.shape === "palm") {
          const a = (i / s.stars) * Math.PI * 2 + random() * 0.3, up = 0.15 + random() * 0.75
          v.set(Math.cos(a) * Math.sqrt(1 - up * up), up, Math.sin(a) * Math.sqrt(1 - up * up))
          fast = 0.75 + random() * 0.3
        } else if (s.shape === "ring" && i >= s.stars * s.heart) {
          const a = (i / (s.stars * (1 - s.heart))) * Math.PI * 2
          v.set(Math.cos(a), 0, Math.sin(a)).applyQuaternion(lean)
          v.x += (random() - 0.5) * 0.09
          v.y += (random() - 0.5) * 0.09
          fast = random() < 0.12 ? 0 : 0.96 + (random() - 0.5) * 0.13
        } else {
          // Evenly over a ball, a little off, the way the stars are packed.
          const inner = Math.ceil(s.stars * s.heart), j = i < inner ? i : i - inner, n = i < inner ? inner : s.stars - inner, y = Math.max(-1, Math.min(1, 1 - (2 * (j + 0.5)) / n)), a = j * 2.399963
          v.set(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y)).applyQuaternion(turn)
          v.x += (random() - 0.5) * 0.13
          v.y += (random() - 0.5) * 0.13
          v.z += (random() - 0.5) * 0.13
          if (s.shape === "crown") v.y = v.y * 0.8 + 0.25
          if (i < s.stars * s.heart) {
            heart = 1
            fast *= 0.46
          }
        }
        if (s.shape === "ring" && i < s.stars * s.heart) fast *= 0.9
        d.set([v.x, v.y, v.z, used ? fast : 0], k)
        m.set([(heart ? 0.55 : 0.64) + random() * 0.38, heart, random(), slot], k)
        if (used && !heart) dirs.push([v.x, v.y, v.z, fast])
      }
      const gd = glitDir.array as Float32Array, gm = glitMix.array as Float32Array
      for (let i = 0; i < GLITTER; i++) {
        const k = (slot * GLITTER + i) * 4
        gd.set(dirs[Math.floor(random() * dirs.length)], k)
        gm.set([0.04 + 0.92 * Math.pow(random(), 0.8), 0.5 + random() * 1.3, random(), slot], k)
      }
      const pd = puffDir.array as Float32Array, pm = puffMix.array as Float32Array
      for (let i = 0; i < PUFFS; i++) {
        const k = (slot * PUFFS + i) * 4, y = 1 - (2 * (i + 0.5)) / PUFFS, a = i * 2.4 + slot
        pd.set([Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y), 0.35 + random() * 0.6], k)
        pm.set([random(), random(), 0, slot], k)
      }
      for (const [a, n] of [[starDir, STARS], [starMix, STARS], [glitDir, GLITTER], [glitMix, GLITTER], [puffDir, PUFFS], [puffMix, PUFFS]] as const) changed(a, slot, n)
    },
    shed(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, c: Rgb, size: number, when: number) {
      const k = wrote * 4
      ;(tAt.array as Float32Array).set([x, y, z, when], k)
      ;(tGo.array as Float32Array).set([vx, vy, vz, life], k)
      ;(tInk.array as Float32Array).set([...c, size], k)
      for (const a of [tAt, tGo, tInk]) {
        a.addUpdateRange(k, 4)
        a.needsUpdate = true
      }
      wrote = (wrote + 1) % TRAIL
    },
    step(dt: number, now: number) {
      uNow.value = now
      for (let i = 0; i < SLOTS; i++) if (ages[i] >= 0) burst[i].w = ages[i] = ages[i] > 9.5 ? -1 : ages[i] + dt
    },
    dispose() {
      for (const g of [strip, glit, trail, puffs]) g.dispose()
    },
  }
}
