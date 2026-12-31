import * as THREE from "three"

/** Shared by everything that is drawn, once per view: the straight one and the one in the water. */
export const LIGHTS = 6
export const MAP = { x0: -150, x1: 290, z0: -260, z1: 180 } as const
export const FULL = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }"

/** The evening: deep blue overhead, the last of the day low on the left. */
const SKY = /* glsl */ `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.7; a *= 0.5; } return s; }
vec3 air(vec3 d) {
  float h = max(d.y, 0.0), west = (1.0 - smoothstep(-0.9, 0.75, d.x / max(length(d.xz), 1e-3)));
  vec3 c = mix(vec3(0.022, 0.078, 0.168), vec3(0.0055, 0.0165, 0.062), 1.0 - exp(-h * 3.4));
  c += vec3(0.040, 0.105, 0.120) * exp(-h * 9.0) * (0.35 + 0.65 * west);
  c += vec3(0.62, 0.255, 0.115) * exp(-h * 17.0) * west * west * 0.62;
  c += vec3(0.24, 0.075, 0.085) * exp(-h * 8.0) * west * west * 0.42;
  return c;
}`

export const RAY = /* glsl */ `
uniform mat4 uInv; uniform vec3 uEye;
vec3 ray(vec2 uv) { vec4 a = uInv * vec4(uv * 2.0 - 1.0, 1.0, 1.0); return normalize(a.xyz / a.w - uEye); }
`

const G_VERT = /* glsl */ `
in vec4 aC; in vec4 aG; uniform mat4 uVP; out vec3 vP; out vec3 vN; out vec3 vC; out vec3 vG; out float vR;
void main() { vP = position; vN = normal; vC = aC.rgb * aC.rgb; vG = aG.rgb * 10.0; vR = aC.a; gl_Position = uVP * vec4(position, 1.0); }`
const G_FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oN; layout(location = 2) out vec4 oE;
in vec3 vP; in vec3 vN; in vec3 vC; in vec3 vG; in float vR; uniform vec3 uEye; uniform float uFlip;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
vec3 rough(vec2 g) {
  g *= 0.9; float e = 0.35, h = vnoise(g) + 0.6 * vnoise(g * 2.3);
  return vec3(h, vnoise(g + vec2(e, 0.0)) + 0.6 * vnoise((g + vec2(e, 0.0)) * 2.3) - h, vnoise(g + vec2(0.0, e)) + 0.6 * vnoise((g + vec2(0.0, e)) * 2.3) - h);
}
void main() {
  if (uFlip > 0.5 && vP.y < 0.0) discard;
  vec3 n = normalize(vN + 1e-6);
  // Limewash: patched, streaked by rain, darker where the wall meets the wet.
  vec2 q = vec2(vP.x + vP.z * 0.7, vP.y);
  float m = vnoise(q * vec2(0.9, 0.5)) * 0.5 + vnoise(q * vec2(4.5, 0.8)) * 0.3 + vnoise(q * 7.0) * 0.2;
  vec3 c = vC * (0.80 + 0.36 * m);
  if (vR > 0.75) {
    // Stones and tufts, as fine as they still show from across the water, laid on from whichever side faces it.
    vec3 w = abs(n); w *= w; w *= w; w /= w.x + w.y + w.z;
    vec3 h = rough(vP.xz) * w.y + rough(vP.xy + 31.0) * w.z + rough(vP.zy + 67.0) * w.x;
    n = normalize(n - (vec3(h.y, 0.0, h.z) * w.y + vec3(h.yz, 0.0) * w.z + vec3(0.0, h.z, h.y) * w.x) * 0.9); c *= 0.62 + 0.55 * h.x;
  } else if (vR > 0.25) {
    // Laid stone: courses of uneven blocks with dark joints.
    vec2 b = vec2(abs(n.x) > 0.7 ? vP.z : vP.x, abs(n.y) > 0.7 ? vP.z : vP.y) * vec2(1.15, 2.1);
    b.y += 0.35 * vnoise(b * vec2(0.6, 0.2)); float line = floor(b.y); b.x = b.x * (0.7 + 0.6 * hash(vec2(line, 3.0))) + hash(vec2(line, 1.0)) * 9.0;
    vec2 f = fract(b), id = vec2(floor(b.x), line), px = fwidth(b) + 0.02;
    float joint = smoothstep(0.0, 0.10 + px.x, min(f.x, 1.0 - f.x)) * smoothstep(0.0, 0.14 + px.y, min(f.y, 1.0 - f.y));
    c *= (0.72 + 0.5 * hash(id)) * mix(1.0, 0.45 + 0.55 * joint, 1.0 - smoothstep(0.25, 0.7, max(px.x, px.y)));
  } else if (abs(n.y) < 0.5) c *= mix(vec3(0.42, 0.40, 0.33), vec3(1.0), smoothstep(-0.2, 1.7, vP.y + m));
  oA = vec4(c, 1.0);
  oN = vec4(n, length(vP - uEye));
  oE = vec4(vG * (0.75 + 0.5 * vnoise(vP.xy * 1.7 + vP.z)), 1.0);
}`

const HIGH_VERT = "out float vY; uniform vec4 uMap; void main() { vY = position.y; gl_Position = vec4((position.xz - uMap.xy) / uMap.zw * 2.0 - 1.0, 0.0, 1.0); gl_Position.z = 0.9 - position.y / 200.0; }"
const HIGH_FRAG = "precision highp float; in float vY; out vec4 o; void main() { o = vec4(vY); }"

const TOWN = /* glsl */ `
uniform sampler2D tA, tN, tHigh; uniform vec4 uMap;
float roofs(vec2 p) { return texture2D(tHigh, (p - uMap.xy) / uMap.zw).r; }
`
/** What does not change while the picture has this shape: the sky, and the evening on the walls. */
const STILL = /* glsl */ `varying vec2 vUv; ${RAY} ${TOWN} ${SKY} uniform sampler2D tE; uniform float uStars;
void main() {
  vec4 a = texture2D(tA, vUv), n4 = texture2D(tN, vUv);
  vec3 d = ray(vUv), c = vec3(0.0);
  if (d.y > 0.0) {
    c = air(d);
    // Long thin clouds, lit from below where the day still is.
    vec2 q = vec2(atan(d.x, -d.z) * 2.2, d.y * 13.0);
    float w = fbm(q * vec2(1.0, 1.0) + fbm(q * 0.7) * 1.4), band = smoothstep(0.02, 0.10, d.y) * (1.0 - smoothstep(0.16, 0.55, d.y));
    float west = (1.0 - smoothstep(-0.9, 0.75, d.x / length(d.xz)));
    c = mix(c, c * 0.62 + vec3(0.20, 0.072, 0.075) * west * west * exp(-d.y * 7.0), smoothstep(0.46, 0.72, w) * band * 0.8);
    vec2 s = vec2(atan(d.x, -d.z), d.y) * 420.0, i = floor(s), f = fract(s) - 0.5;
    float r = hash(i);
    c += vec3(0.8, 0.9, 1.1) * step(0.991, r) * exp(-dot(f, f) * 22.0) * smoothstep(0.16, 0.5, d.y) * (0.04 + 0.42 * pow(hash(i + 9.0), 3.0)) * uStars;
    c *= 1.0 - a.a;
  }
  if (a.a > 0.004) {
    float far = n4.a / a.a; vec3 n = normalize(n4.xyz + 1e-5), p = uEye + d * far, sum = vec3(0.0);
    vec3 from = p + n * 0.75 + vec3(0.0, 0.12, 0.0);
    for (int k = 0; k < 16; k++) {
      float t = (float(k) + 0.5) * 0.3926991; vec2 h = vec2(cos(t), sin(t));
      float rise = 0.0, l = 0.7;
      for (int j = 0; j < 11; j++) { rise = max(rise, (roofs(from.xz + h * l) - from.y) / l); l *= 1.55; }
      float hor = rise / sqrt(1.0 + rise * rise);
      for (int e = 0; e < 4; e++) {
        float se = (float(e) + 0.5) * 0.25; vec3 w = vec3(h * sqrt(1.0 - se * se), se).xzy;
        float see = smoothstep(-0.16, 0.10, se - hor);
        // What the sky does not light, the neighbours do a little.
        sum += max(dot(n, w), 0.0) * mix(vec3(0.030, 0.034, 0.040), air(w), see);
      }
    }
    sum *= 2.0 / 64.0;
    c += a.rgb * sum * 1.9 + texture2D(tE, vUv).rgb * 0.62;
    float mist = 1.0 - exp(-far * 0.00042);
    c = mix(c, vec3(0.040, 0.088, 0.135) * a.a, mist);
  }
  gl_FragColor = vec4(c, 1.0);
}`

/** One street lamp: a square on the screen just big enough for its reach. */
const LAMP_VERT = /* glsl */ `attribute vec4 aAt; attribute float aP; uniform mat4 uVP; varying vec4 vAt; varying float vPow;
void main() {
  vec4 c = uVP * vec4(aAt.xyz, 1.0), e = uVP[1] * aAt.w * 1.2, r = uVP[0] * aAt.w * 1.2;
  vAt = aAt; vPow = aP;
  gl_Position = vec4(c.xy + vec2(length(r.xy), max(length(e.xy), length(r.xy))) * position.xy * 1.15, 0.0, c.w);
}`
const LAMP_FRAG = /* glsl */ `varying vec4 vAt; varying float vPow; ${RAY} ${TOWN} uniform vec2 uPx;
void main() {
  vec2 uv = gl_FragCoord.xy * uPx; vec4 a = texture2D(tA, uv), n4 = texture2D(tN, uv);
  if (a.a < 0.004) discard;
  vec3 p = uEye + ray(uv) * n4.a / a.a, l = vAt.xyz - p; float d = length(l);
  if (d > vAt.w) discard;
  float edge = 1.0 - d / vAt.w, facing = dot(normalize(n4.xyz + 1e-5), l / d);
  gl_FragColor = vec4(a.rgb * vec3(1.0, 0.50, 0.17) * vPow * edge * edge * (0.10 + max(facing, 0.0)) * 13.0 / (d * d + 5.0), 0.0);
}`

/** Who sees a shell that has just burst: walked across the roofs, once for each. */
const SEEN = /* glsl */ `varying vec2 vUv; ${RAY} ${TOWN} uniform vec3 uAt;
void main() {
  vec4 a = texture2D(tA, vUv), n4 = texture2D(tN, vUv);
  if (a.a < 0.004) { gl_FragColor = vec4(1.0); return; }
  vec3 n = normalize(n4.xyz + 1e-5), p = uEye + ray(vUv) * n4.a / a.a + n * 0.7, l = uAt - p;
  float far = length(l), t = 0.9, lit = 1.0; l /= far;
  for (int i = 0; i < 44; i++) {
    vec3 q = p + l * t;
    if (q.y > 125.0 || t > far) break;
    lit = min(lit, 0.5 + 0.5 * (q.y - roofs(q.xz)) / (0.12 * t + 0.25));
    t *= 1.115; t += 0.12;
  }
  lit = clamp(lit, 0.0, 1.0);
  gl_FragColor = vec4(lit * lit * (3.0 - 2.0 * lit));
}`

const seenAll = Array.from({ length: LIGHTS }, (_, i) => `uniform sampler2D tSeen${i};`).join("\n")
const addAll = Array.from({ length: LIGHTS }, (_, i) => `  if (uGlow[${i}].x + uGlow[${i}].y + uGlow[${i}].z > 0.0) sum += shell(p, n, uAt[${i}].xyz, uGlow[${i}]) * (0.03 + 0.97 * texture2D(tSeen${i}, uv).r);`).join("\n")
/** The town by the light of whatever is in the sky right now. */
export const LIT = /* glsl */ `
uniform sampler2D tStill; uniform vec4 uAt[${LIGHTS}]; uniform vec3 uGlow[${LIGHTS}];
${seenAll}
vec3 shell(vec3 p, vec3 n, vec3 at, vec3 glow) {
  vec3 l = at - p; float d2 = dot(l, l);
  // It is a ball of light thirty metres across, not a point.
  return glow * max(0.0, dot(n, l / sqrt(d2)) * 0.95 + 0.05) / ((d2 + 500.0) * (0.72 + d2 / 26000.0));
}
vec3 town(vec2 uv, vec3 d) {
  vec3 c = texture2D(tStill, uv).rgb; vec4 a = texture2D(tA, uv);
  if (a.a < 0.004) return c;
  vec4 n4 = texture2D(tN, uv); vec3 n = normalize(n4.xyz + 1e-5), p = uEye + d * n4.a / a.a, sum = vec3(0.0);
${addAll}
  return c + a.rgb * sum;
}`

/** The picture in the water before the water has moved it. */
const DRY = /* glsl */ `varying vec2 vUv; ${RAY} ${TOWN} ${LIT} void main() { gl_FragColor = vec4(town(vUv, ray(vUv)), 1.0); }`

/** The picture itself: sky, town and harbour. */
const WHOLE = /* glsl */ `varying vec2 vUv; ${RAY} ${TOWN} ${LIT}
uniform sampler2D tMirror, tWave; uniform float uTime, uTan, uAspect;
vec2 slope(vec2 p, float px) {
  vec2 s = vec2(0.0);
  s += (texture2D(tWave, p * 0.0135 + uTime * vec2(0.0060, 0.0042)).xy - 0.5) * 0.10;
  s += (texture2D(tWave, p.yx * 0.041 + uTime * vec2(-0.012, 0.0092)).xy - 0.5) * 0.15 * (1.0 - smoothstep(0.7, 3.0, px));
  s += (texture2D(tWave, p * 0.17 + uTime * vec2(0.021, -0.034)).xy - 0.5) * 0.10 * (1.0 - smoothstep(0.2, 0.9, px));
  return s;
}
vec3 glass(vec2 uv, float soft) { return textureLod(tMirror, clamp(vec2(uv.x, uv.y * 0.5 + 0.5), vec2(0.002), vec2(0.998)), soft).rgb; }
void main() {
  vec3 d = ray(vUv); vec4 a = texture2D(tA, vUv);
  vec3 c = town(vUv, d);
  if (d.y < 0.0 && a.a < 0.996) {
    float far = -uEye.y / d.y; vec2 p = uEye.xz + d.xz * far; float px = far * uTan * 2.0 / 900.0, graze = -d.y;
    vec2 along = normalize(d.xz), s = slope(p, px / max(graze, 0.05));
    // A gust now and then: patches where the picture breaks up.
    float gust = texture2D(tWave, p * 0.0031 + uTime * 0.0021).z;
    s *= 0.42 + 0.85 * smoothstep(0.40, 0.68, gust);
    float up = dot(s, along), side = dot(s, vec2(-along.y, along.x));
    float fine = 0.022 + 0.034 * smoothstep(20.0, 240.0, far) + 0.018 * smoothstep(0.42, 0.7, gust);
    vec3 r = vec3(0.0); float sum = 0.0;
    for (int i = -3; i <= 3; i++) {
      float k = float(i) / 3.0, w = exp(-k * k * 1.6);
      vec2 o = vec2(side * graze * 1.6 / uAspect, (up + k * fine) ) / (uTan * 2.0);
      r += glass(vUv + o, 1.5) * w; sum += w;
    }
    r /= sum;
    // Now and then a ripple stands steep enough to catch what is high above.
    float spark = texture2D(tWave, p * vec2(0.13, 0.10) + uTime * vec2(0.013, -0.029)).w, fleck = texture2D(tWave, p * vec2(0.31, 0.27) - uTime * vec2(0.031, 0.023)).w;
    float steep = smoothstep(0.40, 0.78, spark * 0.5 + fleck * 0.5);
    vec3 high = vec3(0.0);
    for (int i = 1; i <= 7; i++) { float k = float(i); vec3 g = glass(vUv + vec2((side * graze * 2.0 + (fleck - 0.45) * (0.16 + k * 0.05)) / uAspect, -k * 0.115 - spark * 0.09), 4.0); float l = max(g.r, max(g.g, g.b)); high += g * smoothstep(0.02, 0.5, l) * exp(-k * 0.16); }
    r += smoothstep(-14.0, 12.0, p.y) * high * (0.10 + 1.3 * steep * steep) * 0.78;
    float f = 0.02 + 0.98 * pow(clamp(1.0 - graze - up * 0.35, 0.0, 1.0), 4.2);
    vec3 sea = vec3(0.0060, 0.0270, 0.0400);
    for (int i = 0; i < ${LIGHTS}; i++) { vec3 l = uAt[i].xyz - vec3(p.x, 0.0, p.y); sea += vec3(0.008, 0.022, 0.024) * uGlow[i] * l.y / (length(l) * (dot(l, l) + 500.0)); }
    // Whatever stands in the water keeps the light off it just in front.
    float foot = 0.0;
    for (int i = 1; i <= 4; i++) foot = max(foot, texture2D(tA, vUv + vec2(side * 0.02, float(i) * 1.9 / (far * uTan * 2.0) * (0.55 + 0.9 * fleck) * 0.5)).a * (1.0 - 0.21 * float(i)));
    r *= 1.0 - 0.8 * foot; sea *= 1.0 - 0.6 * foot;
    vec3 w = sea + r * min(0.92, f * 1.35 + 0.04);
    // Far out, the water goes into the haze it lies under.
    w = mix(w, texture2D(tStill, vec2(vUv.x, min(vUv.y + graze / (uTan * 2.0) + 0.012, 0.99))).rgb, 0.75 * smoothstep(500.0, 5000.0, far));
    c += w * (1.0 - a.a);
  }
  gl_FragColor = vec4(c, 1.0);
}`

/** Ripples, three octaves of them that tile: slopes in x and y, and a slow patchiness in z. */
export function ripples() {
  const n = 256, h = new Float32Array(n * n), data = new Uint8Array(n * n * 4)
  const cell = (k: number, s: number) => {
    const g = Array.from({ length: k * k }, (_, i) => { const v = Math.sin(i * 91.7 + s * 47.3) * 43758.5453; return v - Math.floor(v) })
    return (x: number, y: number) => {
      const u = (x / n) * k, v = (y / n) * k, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b)
      const at = (c: number, d: number) => g[(d % k) * k + (c % k)]
      return (at(i, j) * (1 - p) + at(i + 1, j) * p) * (1 - q) + (at(i, j + 1) * (1 - p) + at(i + 1, j + 1) * p) * q
    }
  }
  const [a, b, c, d] = [cell(8, 1), cell(17, 2), cell(37, 3), cell(5, 4)]
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) h[y * n + x] = a(x, y) + b(x, y) * 0.5 + c(x, y) * 0.24
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, sx = h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)], sy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]
    data.set([Math.max(0, Math.min(255, 127.5 + sx * 900)), Math.max(0, Math.min(255, 127.5 + sy * 900)), 255 * (d(x, y) * 0.6 + a(x, y) * 0.4), 255 * (a(x, y) * 0.45 + b(x, y) * 0.35 + c(x, y) * 0.2)], i * 4)
  }
  const t = new THREE.DataTexture(data, n, n)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

export interface Shells {
  uAt: { value: THREE.Vector4[] }
  uGlow: { value: THREE.Vector3[] }
}

export type View = ReturnType<typeof createTownLight>["straight"]

/** The town and its light, twice: as it is, and as the harbour sees it. */
export function createTownLight(renderer: THREE.WebGLRenderer, geometry: THREE.BufferGeometry, lamps: THREE.InstancedBufferGeometry, shells: Shells) {
  const half = THREE.HalfFloatType
  const uMap = { value: new THREE.Vector4(MAP.x0, MAP.z0, MAP.x1 - MAP.x0, MAP.z1 - MAP.z0) }
  const high = new THREE.WebGLRenderTarget(1024, 1024, { type: half, format: THREE.RedFormat })
  const wave = ripples()
  const cam = new THREE.Camera()
  const quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2))
  const town = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(geometry)
  const lampMesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(lamps)
  // The sea hides what is under it.
  const sea = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2))
  const [quads, towns, lampsOnly] = [new THREE.Scene().add(quad), new THREE.Scene().add(town), new THREE.Scene().add(lampMesh)]
  for (const m of [quad, town, lampMesh, sea]) m.frustumCulled = false
  const seas = new THREE.Scene().add(sea)
  const highMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: HIGH_VERT, fragmentShader: HIGH_FRAG, uniforms: { uMap }, side: THREE.DoubleSide })
  const run = (scene: THREE.Scene, to: THREE.WebGLRenderTarget) => {
    renderer.setRenderTarget(to)
    renderer.render(scene, cam)
  }

  const view = (flip: boolean) => {
    const g = new THREE.WebGLRenderTarget(4, 4, { count: 3, type: half, samples: 4 })
    g.textures[0].type = THREE.UnsignedByteType
    for (const t of g.textures) t.minFilter = t.magFilter = THREE.NearestFilter
    const still = new THREE.WebGLRenderTarget(4, 4, { type: half, depthBuffer: false })
    const seen = Array.from({ length: LIGHTS }, () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: false }))
    const u: Record<string, THREE.IUniform> = {
      uVP: { value: new THREE.Matrix4() }, uInv: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uFlip: { value: flip ? 1 : 0 }, uPx: { value: new THREE.Vector2() },
      tA: { value: g.textures[0] }, tN: { value: g.textures[1] }, tE: { value: g.textures[2] }, tHigh: { value: high.texture }, uMap, tStill: { value: still.texture }, uStars: { value: flip ? 0.4 : 1 },
      ...shells, ...Object.fromEntries(seen.map((t, i) => [`tSeen${i}`, { value: t.texture }])),
    }
    const full = (fragmentShader: string, more: Record<string, THREE.IUniform> = {}) => new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader, uniforms: { ...u, ...more }, depthTest: false, depthWrite: false })
    const mats = {
      g: new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: G_VERT, fragmentShader: G_FRAG, uniforms: u, side: THREE.DoubleSide }),
      sea: new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: "uniform mat4 uVP; void main() { gl_Position = uVP * vec4(position, 1.0); }", fragmentShader: "precision highp float; layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oN; layout(location = 2) out vec4 oE; void main() { oA = oN = oE = vec4(0.0); }", uniforms: u, side: THREE.DoubleSide }),
      still: full(STILL),
      lamp: new THREE.ShaderMaterial({ vertexShader: LAMP_VERT, fragmentShader: LAMP_FRAG, uniforms: u, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }),
      seen: full(SEEN, { uAt: { value: new THREE.Vector3() } }),
    }
    return {
      u,
      still,
      seen,
      mats,
      g,
      look(camera: THREE.PerspectiveCamera, w: number, h: number) {
        for (const t of [g, still, ...seen]) t.setSize(w, h)
        const vp = u.uVP.value as THREE.Matrix4
        vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        u.uEye.value.copy(camera.position)
        if (flip) {
          vp.multiply(new THREE.Matrix4().makeScale(1, -1, 1))
          // It sees a whole frame further down than we do, where the high ones are.
          vp.premultiply(new THREE.Matrix4().makeTranslation(0, 0.5, 0).multiply(new THREE.Matrix4().makeScale(1, 0.5, 1)))
          u.uEye.value.y *= -1
        }
        u.uInv.value.copy(vp).invert()
        u.uPx.value.set(1 / w, 1 / h)
      },
      /** Everything that waits for the shape of the picture to change. */
      settle() {
        town.material = mats.g
        sea.material = mats.sea
        lampMesh.material = mats.lamp
        renderer.setClearColor(0x000000, 0)
        renderer.setRenderTarget(g)
        renderer.clear()
        run(towns, g)
        if (!flip) run(seas, g)
        quad.material = mats.still
        run(quads, still)
        run(lampsOnly, still)
      },
      see(i: number, at: THREE.Vector3) {
        mats.seen.uniforms.uAt.value.copy(at)
        quad.material = mats.seen
        run(quads, seen[i])
      },
    }
  }
  const straight = view(false), below = view(true)
  const mirror = new THREE.WebGLRenderTarget(4, 4, { type: half, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  const uTime = { value: 0 }, uTan = { value: 1 }, uAspect = { value: 1 }
  const own = (fragmentShader: string, u: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader, uniforms: u, depthTest: false, depthWrite: false })
  const dry = own(DRY, below.u), whole = own(WHOLE, { ...straight.u, tMirror: { value: mirror.texture }, tWave: { value: wave }, uTime, uTan, uAspect })
  return {
    straight,
    below,
    mirror,
    wave,
    cam,
    survey() {
      town.material = highMat
      renderer.setClearColor(0x000000, 1)
      renderer.setRenderTarget(high)
      renderer.clear()
      run(towns, high)
    },
    resize(camera: THREE.PerspectiveCamera, w: number, h: number) {
      const s = Math.min(0.6, Math.sqrt(5e5 / (w * h)))
      const [mw, mh] = [Math.max(4, Math.round(w * s)), Math.max(4, Math.round(h * s))]
      mirror.setSize(mw, mh)
      straight.look(camera, w, h)
      below.look(camera, mw, mh)
      uTan.value = Math.tan((camera.fov * Math.PI) / 360)
      uAspect.value = camera.aspect
      straight.settle()
      below.settle()
    },
    see(i: number, at: THREE.Vector3) {
      straight.see(i, at)
      below.see(i, at)
    },
    drawMirror() {
      quad.material = dry
      run(quads, mirror)
    },
    draw(to: THREE.WebGLRenderTarget, time: number) {
      uTime.value = time
      quad.material = whole
      run(quads, to)
    },
    passes(to: THREE.WebGLRenderTarget) {
      const q = [straight, below].flatMap((v) => [[v.mats.still, cam, v.still], [v.mats.seen, cam, v.seen[0]]] as const)
      const m = (mesh: THREE.Mesh, mat: THREE.Material, t: THREE.WebGLRenderTarget) => {
        const o = new THREE.Mesh(mesh.geometry, mat)
        return [new THREE.Scene().add(o), cam, t] as const
      }
      return [m(town, highMat, high), ...[straight, below].flatMap((v) => [m(town, v.mats.g, v.g), m(sea, v.mats.sea, v.g), m(lampMesh, v.mats.lamp, v.still)]), ...q, [dry, cam, mirror] as const, [whole, cam, to] as const]
    },
    dispose() {
      for (const v of [straight, below]) {
        for (const t of [v.g, v.still, ...v.seen]) t.dispose()
        for (const mat of Object.values(v.mats)) mat.dispose()
      }
      for (const t of [high, mirror, wave, highMat, dry, whole, geometry, lamps, quad.geometry, sea.geometry]) t.dispose()
    },
  }
}
