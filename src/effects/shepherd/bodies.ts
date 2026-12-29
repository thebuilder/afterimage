import * as THREE from "three"
import { FULL_VERT, NOISE, PACK } from "../ice/sky"
import { FLATTEN, LIT } from "./ring"

/** Planet's weather, painted once: long bands, the eddies between them, a few storms. */
export const WEATHER_FRAG = /* glsl */ `
${NOISE}
varying vec2 vUv;
vec3 band(float y) {
  // From the pole down: slate blue, sea green, cream, peach, rose, cream again.
  vec3 c = mix(vec3(0.86, 0.66, 0.56), vec3(0.93, 0.82, 0.72), smoothstep(-0.10, 0.06, y));
  c = mix(c, vec3(0.84, 0.58, 0.50), smoothstep(0.08, 0.14, y) * (1.0 - smoothstep(0.17, 0.25, y)));
  c = mix(c, vec3(0.94, 0.85, 0.76), smoothstep(0.24, 0.31, y));
  c = mix(c, vec3(0.76, 0.66, 0.60), smoothstep(0.36, 0.39, y) * (1.0 - smoothstep(0.41, 0.46, y)));
  c = mix(c, vec3(0.62, 0.69, 0.76), smoothstep(0.46, 0.60, y));
  c = mix(c, vec3(0.40, 0.55, 0.67), smoothstep(0.62, 0.80, y));
  c = mix(c, vec3(0.24, 0.36, 0.52), smoothstep(0.82, 0.97, y));
  return c;
}
vec2 stir(vec2 p) {
  // Only the broad swells of the noise: its fine grain would tear the bands into flakes.
  float e = 0.012, o = textureLod(tN, p, 3.4).x;
  return vec2(textureLod(tN, p + vec2(0.0, e), 3.4).x - o, o - textureLod(tN, p + vec2(e, 0.0), 3.4).x) / e;
}
void main() {
  // Half way round, and from a little below the equator up to the pole.
  float y = vUv.y * 1.25 - 0.25, up = asin(clamp(y, -1.0, 1.0));
  vec2 p = vec2(vUv.x * 2.0, up * 0.6366), q = p;
  float edge = 0.35 + 0.65 * pow(abs(sin(up * 21.0 + 0.6)), 3.0), calm = 1.0 - 0.6 * smoothstep(0.5, 1.0, up);
  // Eddies within eddies, liveliest where two winds rub.
  q += stir(q * vec2(1.0, 2.0)) * vec2(0.030, 0.0050) * calm;
  q += stir(q * vec2(3.0, 5.0) + 0.21) * vec2(0.0120, 0.0024) * edge * calm;
  q += stir(q * vec2(7.0, 10.0) + 0.47) * vec2(0.0052, 0.0013) * edge * calm;
  q += stir(q * vec2(17.0, 21.0) + 0.83) * vec2(0.0019, 0.0006) * calm;
  float ring = 0.0, egg = 0.0;
  for (int i = 0; i < 12; i++) {
    float k = float(i);
    vec2 at = vec2(fract(sin(k * 12.98) * 43758.5), 0.10 + 0.72 * fract(sin(k * 78.2) * 24634.6));
    vec2 v = vec2((fract(vUv.x - at.x + 0.5) - 0.5) * 3.1416 * cos(at.y), up - at.y);
    float size = 0.008 + 0.020 * pow(fract(sin(k * 39.4) * 9631.2), 2.0), d = length(v * vec2(0.6, 1.0)) / size, turn = 2.6 * exp(-d * d * 0.35);
    q += (mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * v - v) * 0.6366 * vec2(0.8, 1.0);
    egg += exp(-d * d * 1.4); ring += exp(-pow((d - 1.5) / 0.45, 2.0));
  }
  float yy = q.y / 0.6366;
  vec3 c = band(sin(yy) + (texture2D(tN, q * vec2(1.0, 6.0)).x - 0.5) * 0.035);
  float broad = texture2D(tN, vec2(q.x * 0.5, yy * 3.1)).x - 0.5, lines = texture2D(tN, vec2(q.x * 0.5, yy * 9.0) + 0.4).x - 0.5, thin = texture2D(tN, vec2(q.x, yy * 27.0) + 0.1).x - 0.5;
  float curl = nz(q * vec2(5.0, 16.0) + 0.2).z - 0.59, puff = nz(q * vec2(9.0, 13.0)).w - 0.5;
  float tone = broad * 0.75 + lines * 0.62 + thin * 0.38;
  c *= 1.0 + tone + curl * 0.42 * edge + puff * 0.16;
  c = mix(c, c * vec3(1.05, 0.90, 0.83), clamp(tone * 2.0 + 0.3, 0.0, 1.0) * 0.55 * calm);
  c = mix(c, vec3(0.97, 0.92, 0.86), clamp(egg, 0.0, 1.0) * 0.6);
  c *= 1.0 - min(ring, 1.0) * 0.20;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`

const TURN = "varying vec3 vN, vP, vL; varying vec2 vUv;"
const PLANET_VERT = /* glsl */ `${TURN}
void main() { vUv = uv; vL = position; vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vN = normalize(position * vec3(1.0, ${(1 / FLATTEN).toFixed(4)}, 1.0)); gl_Position = projectionMatrix * viewMatrix * w; }`
const PLANET = /* glsl */ `${PACK} ${LIT} ${TURN}
uniform sampler2D tSky; uniform float uClock;
void main() {
  vec3 n = normalize(vN), e = normalize(cameraPosition - vP);
  float mu = max(dot(n, e), 0.0), day = dot(n, SUN);
  vec3 c = pow(texture2D(tSky, vec2(vUv.x * 2.0 + uClock * 0.0006, (normalize(vL).y + 0.25) / 1.25)).rgb, vec3(1.5));
  // Haze lies over it, thicker toward the edge, and the last light comes through it red.
  c = mix(c, vec3(0.64, 0.66, 0.68), 0.62 * pow(1.0 - mu, 3.0));
  float lit = smoothstep(-0.09, 1.0, day) * (0.62 + 0.38 * smoothstep(0.0, 0.5, day));
  vec3 warm = mix(vec3(1.15, 0.66, 0.46), vec3(1.0), smoothstep(-0.02, 0.36, day));
  // The rings' own shade lies across the far half.
  vec3 at = normalize(vL) * vec3(1.0, ${FLATTEN}, 1.0); // truly round: low sun makes much of small errors
  float t = -at.y / SUN.y, r = length((at + SUN * t).xz);
  float shade = t > 0.0 && r > 1.2 && r < 2.8 ? exp(-lanesAt(r, max(0.004, fwidth(r) * 1.6)).a * 2.2) : 1.0;
  vec3 col = c * warm * lit * 1.42 * mix(0.05, 1.0, shade) * (0.52 + 0.48 * pow(mu, 0.45));
  // By night it still has the light off the rings.
  col += c * vec3(0.040, 0.042, 0.050) * (0.35 + 0.65 * smoothstep(0.9, 0.0, abs(n.y)));
  gl_FragColor = pack(col);
}`
const AIR = /* glsl */ `${PACK} ${LIT} ${TURN}
void main() {
  vec3 n = normalize(vN), e = normalize(cameraPosition - vP);
  float x = clamp(-dot(n, e) / 0.172, 0.0, 1.0);
  float day = smoothstep(-0.16, 0.4, dot(n, SUN));
  gl_FragColor = vec4(vec3(0.60, 0.72, 0.86) * pow(x, 3.2) * 0.42 * day, 0.0);
}`

/** The little moon's hills and pits, as a map of heights. */
export const PITS_FRAG = /* glsl */ `
${NOISE}
varying vec2 vUv;
float h3(float k) { return fract(sin(k * 91.345) * 47453.54); }
float ball(vec3 p, float s) { vec3 w = pow(abs(normalize(p)), vec3(4.0)); w /= w.x + w.y + w.z; return texture2D(tN, p.yz * s).x * w.x + texture2D(tN, p.zx * s + 0.3).x * w.y + texture2D(tN, p.xy * s + 0.6).x * w.z - 0.5; }
void main() {
  float a = vUv.x * 6.2831853, b = (vUv.y - 0.5) * 3.14159265;
  vec3 p = vec3(cos(b) * cos(a), sin(b), cos(b) * sin(a));
  float h = ball(p, 0.10) * 0.30 + ball(p, 0.7) * 0.035 + ball(p, 2.1) * 0.022 + ball(p, 5.0) * 0.010, fresh = 0.0;
  // Ice that rained down on its waist.
  h += 0.035 * exp(-pow((p.y + 0.05 * sin(a * 2.0 + 1.0)) / 0.17, 2.0)) * (0.7 + 0.6 * ball(p, 0.4));
  for (int i = 0; i < 190; i++) {
    float k = float(i) + 3.0, z = h3(k) * 2.0 - 1.0, g = h3(k + 0.37) * 6.2831853;
    vec3 at = vec3(sqrt(1.0 - z * z) * cos(g), z, sqrt(1.0 - z * z) * sin(g));
    float size = 0.030 + 0.22 * pow(h3(k + 0.71), 5.0) + 0.06 * h3(k + 0.13);
    float d = acos(clamp(dot(p, at), -1.0, 1.0)) / size * (1.0 + 0.35 * ball(p + at, 0.9));
    if (d > 1.8) continue;
    float bowl = d < 1.0 ? d * d - 1.0 : 0.0;
    float rim = exp(-pow((d - 1.0) / 0.20, 2.0));
    h += size * (0.27 * bowl + 0.075 * rim);
    fresh += rim * 0.5 * h3(k + 0.9);
  }
  gl_FragColor = vec4(h, clamp(fresh, 0.0, 1.0), ball(p, 3.0) + 0.5, 1.0);
}`

const MOON_VERT = /* glsl */ `${TURN}
uniform sampler2D tPits; uniform vec3 uShape; uniform float uRelief;
void main() {
  vUv = uv; vL = position;
  vec3 p = position * (1.0 + textureLod(tPits, uv, 2.6).x * 0.9 * uRelief) * uShape;
  vec4 w = modelMatrix * vec4(p, 1.0); vP = w.xyz; vN = normalize(mat3(modelMatrix) * (position / uShape));
  gl_Position = projectionMatrix * viewMatrix * w;
}`
const MOON = /* glsl */ `${PACK} ${LIT} ${TURN}
uniform sampler2D tPits; uniform float uGlow; uniform vec3 uTone; uniform float uRelief;
void main() {
  // The slope of the real surface, straight from where neighbouring pixels are.
  vec3 n0 = normalize(vN), dx = dFdx(vP), dy = dFdy(vP);
  vec2 px = 1.0 / vec2(textureSize(tPits, 0));
  float w = max(length(vec2(length(dFdx(vL)), length(dFdy(vL)))) * 0.16, px.y);
  float h0 = texture2D(tPits, vUv).x;
  vec3 pol = vec3(0.0, 1.0, 0.0), east = normalize(cross(pol, normalize(vL)) + 1e-5), north = cross(normalize(vL), east);
  float wide = max(sqrt(1.0 - pow(normalize(vL).y, 2.0)), 0.08);
  float hu = (texture2D(tPits, vUv + vec2(w / wide * 0.5, 0.0)).x - texture2D(tPits, vUv - vec2(w / wide * 0.5, 0.0)).x) / (w * 6.283);
  float hv = (texture2D(tPits, vUv + vec2(0.0, w)).x - texture2D(tPits, vUv - vec2(0.0, w)).x) / (2.0 * w * 3.14159);
  vec3 g = -east * hu * -1.0 + north * hv;
  vec3 n = normalize(n0 - mat3(uTurn) * g * uRelief);
  vec4 pit = texture2D(tPits, vUv);
  float day = dot(n, SUN) * 0.94 + 0.06, lit = max(day, 0.0) / (max(day, 0.0) + 0.55 * max(dot(n, normalize(cameraPosition - vP)), 0.0) + 0.22) * 1.05 + max(day, 0.0) * 0.35;
  lit *= smoothstep(-0.20, 0.34, dot(n0, SUN));
  vec3 c = uTone * (0.80 + 0.35 * (pit.z - 0.5) + 0.30 * pit.y + 0.45 * clamp(pit.x, -0.3, 0.3));
  float pocket = clamp(1.0 + pit.x * 2.4, 0.35, 1.0);
  vec3 col = c * (vec3(1.0, 0.965, 0.91) * 1.25 * lit * past(vP));
  // Bright ice all round lights it from below and the planet from behind.
  col += c * uGlow * pocket * (vec3(0.115, 0.135, 0.160) * smoothstep(0.95, -1.1, n.y) + vec3(0.040, 0.046, 0.055) * (1.0 - n.y * n.y) + vec3(0.15, 0.105, 0.075) * max(dot(n, normalize(-vP)), 0.0) + 0.026);
  gl_FragColor = pack(col);
}`.replace("uniform float uRelief;", "uniform float uRelief; uniform mat4 uTurn;")

const STAR_VERT = /* glsl */ `attribute vec4 aStar; varying vec3 vC; uniform float uDot;
void main() { vC = mix(vec3(1.0, 0.80, 0.62), vec3(0.70, 0.82, 1.0), aStar.y) * aStar.x; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 50.0, 1.0); gl_PointSize = uDot * aStar.z; }`
const STAR = /* glsl */ `varying vec3 vC; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC * max(0.0, exp(-d * d * 4.5) - 0.011) * 1.25, 0.0); }`

export function createBodies(shared: Record<string, THREE.IUniform>, rand: () => number) {
  const group = new THREE.Group()
  const ball = new THREE.SphereGeometry(1, 220, 140)
  const add = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } as const
  const planet = new THREE.Mesh(ball, new THREE.ShaderMaterial({ vertexShader: PLANET_VERT, fragmentShader: PLANET, uniforms: shared }))
  planet.scale.set(1, FLATTEN, 1)
  const air = new THREE.Mesh(ball, new THREE.ShaderMaterial({ vertexShader: PLANET_VERT, fragmentShader: AIR, uniforms: shared, side: THREE.BackSide, ...add }))
  air.scale.set(1.015, FLATTEN * 1.015, 1.015)
  air.renderOrder = 1
  const small = (tone: [number, number, number], shape: [number, number, number], relief: number, glow: number) => {
    const mat = new THREE.ShaderMaterial({ vertexShader: MOON_VERT, fragmentShader: MOON, uniforms: { ...shared, uTone: { value: new THREE.Vector3(...tone) }, uShape: { value: new THREE.Vector3(...shape) }, uRelief: { value: relief }, uGlow: { value: glow }, uTurn: { value: new THREE.Matrix4() } } })
    const m = new THREE.Mesh(ball, mat)
    m.frustumCulled = false
    m.onBeforeRender = () => mat.uniforms.uTurn.value.extractRotation(m.matrixWorld)
    return m
  }
  const moon = small([0.80, 0.77, 0.73], [1.16, 0.82, 0.92], 1.0, 1.55)
  // Two more, far off, on their own rounds.
  const far = small([0.92, 0.94, 0.98], [1, 1, 1], 0.35, 0.3), further = small([0.80, 0.62, 0.42], [1, 1, 1], 0.03, 0.2)
  const N = 7000, at = new Float32Array(N * 3), star = new Float32Array(N * 4)
  for (let i = 0; i < N; i++) {
    const p = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize()
    // Denser along one band.
    if (i % 2) p.addScaledVector(new THREE.Vector3(0.35, 0.8, 0.48).normalize(), -p.dot(new THREE.Vector3(0.35, 0.8, 0.48).normalize()) * 0.8).normalize()
    p.toArray(at, i * 3)
    const m = Math.pow(rand(), 7)
    star.set([0.40 + 0.7 * m, rand(), 4.2 + 2.6 * m, 0], i * 4)
  }
  const dots = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(at, 3)).setAttribute("aStar", new THREE.BufferAttribute(star, 4))
  const stars = new THREE.Points(dots, new THREE.ShaderMaterial({ vertexShader: STAR_VERT, fragmentShader: STAR, uniforms: { uDot: shared.uDot }, ...add, depthTest: true }))
  stars.frustumCulled = false
  stars.renderOrder = 0
  group.add(planet, air, moon, far, further, stars)
  return {
    group, planet, moon, far, further,
    dispose() {
      ball.dispose()
      dots.dispose()
      for (const m of [planet, air, moon, far, further, stars]) (m.material as THREE.Material).dispose()
    },
  }
}
export { FULL_VERT }
