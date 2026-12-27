import * as THREE from "three"
import { FULL_VERT, PACK } from "../ice/sky"
import { FIELD, FOCUS, LIGHT } from "./light"

type Shared = Record<string, THREE.IUniform>

/** The water: ripples, the shape of its surface, the light it gathers, and the surface as seen. */
export const DENTS = 12

/** A damped wave on a grid: height now, and a step ago. */
const RIPPLE = /* glsl */ `
uniform sampler2D tWas; uniform vec2 uCell; uniform vec4 uDents[${DENTS}]; uniform int uCount; uniform float uGain;
${FIELD}
varying vec2 vUv;
void main() {
  vec2 c = texture2D(tWas, vUv).xy;
  float l = texture2D(tWas, vUv + vec2(uCell.x, 0.0)).x + texture2D(tWas, vUv - vec2(uCell.x, 0.0)).x + texture2D(tWas, vUv + vec2(0.0, uCell.y)).x + texture2D(tWas, vUv - vec2(0.0, uCell.y)).x - 4.0 * c.x;
  float h = c.x + (c.x - c.y) * 0.987 + 0.24 * l;
  h *= 0.996;
  vec2 p = (vUv - 0.5) / uField.zw + uField.xy;
  for (int i = 0; i < ${DENTS}; i++) {
    if (i >= uCount) break;
    vec2 o = (p - uDents[i].xy) / uDents[i].w;
    float r = dot(o, o);
    // Pressed down in the middle, up round it: water goes somewhere.
    h -= uDents[i].z * uGain * (1.0 - 0.5 * r) * exp(-r);
  }
  // Dies out at the edge instead of coming back.
  vec2 e = min(vUv, 1.0 - vUv);
  h *= mix(0.9, 1.0, smoothstep(0.0, 0.05, min(e.x, e.y)));
  gl_FragColor = vec4(clamp(h, -4.0, 4.0), c.x, 0.0, 1.0);
}`

/** Slope and height of the whole surface: the ripples on top of the pond's own slow stirring. */
const SURFACE = /* glsl */ `
uniform sampler2D tRipple; uniform vec2 uCell; uniform float uTime;
${FIELD}
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) / uField.zw + uField.xy;
  vec2 m = 1.0 / (uCell / uField.zw);
  float s = 0.0050;
  vec2 g = s * 0.5 * m * vec2(texture2D(tRipple, vUv + vec2(uCell.x, 0.0)).x - texture2D(tRipple, vUv - vec2(uCell.x, 0.0)).x, texture2D(tRipple, vUv + vec2(0.0, uCell.y)).x - texture2D(tRipple, vUv - vec2(0.0, uCell.y)).x);
  float h = texture2D(tRipple, vUv).x * s;
  // Short waves from every side, none of them long-lived in one place.
  float f = 10.0, a = 0.7;
  vec2 q = p + 0.05 * vec2(sin(p.y * 3.1 + uTime * 0.21), sin(p.x * 2.7 - uTime * 0.17));
  for (int i = 0; i < 15; i++) {
    vec2 d = vec2(cos(a), sin(a));
    float k = dot(q, d) * f + uTime * sqrt(9.8 * f + 0.000074 * f * f * f) * 0.30 + float(i) * 1.7;
    float here = 0.6 + 0.4 * sin(dot(p, vec2(d.y, -d.x)) * 2.1 + float(i) * 2.0 + uTime * 0.13);
    float slope = 0.036 * here;
    g += d * cos(k) * slope; h += sin(k) * slope / f;
    f *= 1.135; a += 2.39996;
  }
  gl_FragColor = vec4(g, h, 1.0);
}`

/** Sunlight followed down through the surface: a sheet of it, bent, bright where it is squeezed together. */
const NET_VERT = /* glsl */ `
uniform sampler2D tSurf;
${FIELD}
varying vec2 vFrom; varying vec2 vTo;
void main() {
  vec2 g = textureLod(tSurf, uv, 0.0).xy;
  vFrom = (uv - 0.5) / uField.zw;
  vTo = vFrom + g * 0.27 * ${FOCUS.toFixed(2)} * 1.9;
  gl_Position = vec4(vTo * uField.zw * 2.0, 0.0, 1.0);
}`
const NET_FRAG = /* glsl */ `
varying vec2 vFrom; varying vec2 vTo;
void main() {
  vec2 a = dFdx(vFrom), b = dFdy(vFrom), c = dFdx(vTo), d = dFdy(vTo);
  float was = abs(a.x * b.y - a.y * b.x), is = abs(c.x * d.y - c.y * d.x);
  gl_FragColor = vec4(min(was / max(is, 1e-9), 14.0), 0.0, 0.0, 1.0);
}`

const FACE = /* glsl */ `
${PACK} ${LIGHT}
uniform sampler2D tUnder; uniform sampler2D tRipple; uniform vec2 uCell; uniform vec3 uEye; uniform mat4 uRay; uniform vec2 uPerMetre; uniform vec2 uRes;
varying vec2 vUv;
/** The garden overhead: branches in leaf with the sky between them. */
vec3 above(vec3 r, float blur) {
  vec2 q = r.xz / max(r.y, 0.15) * 5.0 + vec2(sin(uTime * 0.31), cos(uTime * 0.27)) * 0.03;
  float n = textureLod(tN, q * 0.045 + 0.37, blur).x * 0.62 + textureLod(tN, q * 0.15 + 0.1, blur).y * 0.26 + textureLod(tN, q * 0.62, blur).x * 0.12;
  // Soft on purpose: seen through ripples, anything finer folds up into contour lines.
  float leaf = smoothstep(0.26, 0.60, n);
  vec3 sky = mix(vec3(0.62, 1.00, 1.35), vec3(1.25, 1.50, 1.62), 1.0 - smoothstep(0.24, 0.36, n));
  return mix(sky, vec3(0.012, 0.028, 0.012), leaf);
}
void main() {
  vec4 far = uRay * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 v = normalize(far.xyz / far.w - uEye);
  vec2 p = uEye.xz + v.xz * (-uEye.y / v.y);
  vec4 s = texture2D(tSurf, onField(p));
  float deep = texture2D(tUnder, vUv).a;
  vec2 off = s.xy * 0.27 * uPerMetre * vec2(1.0, -1.0);
  // Whatever the bent ray lands on may lie less deep than what is straight below.
  float d2 = texture2D(tUnder, vUv + off * deep).a;
  off *= min(deep, d2);
  vec3 c;
  c.g = texture2D(tUnder, vUv + off).g;
  c.r = texture2D(tUnder, vUv + off * 0.94).r;
  c.b = texture2D(tUnder, vUv + off * 1.06).b;

  // What floats throws its shade into the water right under it, not only on the bottom.
  float roof = 0.0;
  for (int i = 0; i < 8; i++) {
    float f = (float(i) + 0.5) / 8.0, a = float(i) * 2.39996;
    roof += smoothstep(-0.004, 0.003, textureLod(tCast, onField(entry(vec3(p.x, -0.035, p.y)) + vec2(cos(a), sin(a)) * sqrt(f) * 0.020), 0.0).x);
  }
  c *= 1.0 - 0.42 * roof / 8.0;

  // The finest ripples are too small for the grid; they only catch the light.
  vec2 fine = (nz(p * 0.9 + uTime * vec2(0.011, 0.007)).xy - 0.5) * 0.050 + (nz(p * 3.1 - uTime * vec2(0.016, 0.021)).xy - 0.5) * 0.030;
  vec3 n = normalize(vec3(-s.x - fine.x, 1.0, -s.y - fine.y));
  float cosi = max(dot(-v, n), 0.0);
  float fres = 0.021 + 0.979 * pow(1.0 - cosi, 5.0);
  // The pond's own stirring hardly shows in the shine; what the hand and the fish do shows in full.
  vec2 at_ = onField(p), m = 0.0039 * uField.zw / uCell;
  vec2 ring = m * vec2(texture2D(tRipple, at_ + vec2(uCell.x, 0.0)).x - texture2D(tRipple, at_ - vec2(uCell.x, 0.0)).x, texture2D(tRipple, at_ + vec2(0.0, uCell.y)).x - texture2D(tRipple, at_ - vec2(0.0, uCell.y)).x);
  vec3 r = reflect(v, normalize(vec3(n.x * 0.30 - ring.x * 0.6, n.y, n.z * 0.30 - ring.y * 0.6)));
  c = c * (1.0 - fres) + above(r, 4.6) * fres * 0.66 * (0.55 + 0.45 * uLight);
  float sun = shade(p) * uLight;
  // Each ring turns one side to the open sky and the other to the trees.
  float tilt = dot(ring, vec2(0.62, 0.78));
  c *= 1.0 - 0.45 * smoothstep(0.02, 0.35, -tilt);
  c += vec3(0.42, 0.48, 0.48) * smoothstep(0.02, 0.45, tilt) * (0.45 + 0.55 * sun);
  vec3 h = normalize(SUN - v);
  float nh = dot(n, h);
  c += vec3(1.0, 0.95, 0.84) * sun * 12.0 * smoothstep(0.9995, 0.99996, nh) * smoothstep(0.16, 0.30, length(s.xy));
  gl_FragColor = pack(c);
}`

/** A fine flat grid. Written straight into typed arrays: three's own plane takes five times as long at this size. */
function sheetGeometry(nx: number, ny: number) {
  const n = (nx + 1) * (ny + 1)
  const [position, uv, index] = [new Float32Array(n * 3), new Float32Array(n * 2), new Uint32Array(nx * ny * 6)]
  let [k, o] = [0, 0]
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++, k++) {
      uv[k * 2] = i / nx
      uv[k * 2 + 1] = j / ny
      if (i === nx || j === ny) continue
      index[o++] = k
      index[o++] = k + 1
      index[o++] = k + nx + 1
      index[o++] = k + 1
      index[o++] = k + nx + 2
      index[o++] = k + nx + 1
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.BufferAttribute(position, 3))
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2))
  g.setIndex(new THREE.BufferAttribute(index, 1))
  return g
}

export function createWater(shared: Shared) {
  const wave = { type: THREE.HalfFloatType, depthBuffer: false } as const
  const ripples = [new THREE.WebGLRenderTarget(4, 4, wave), new THREE.WebGLRenderTarget(4, 4, wave)]
  const surface = new THREE.WebGLRenderTarget(4, 4, wave)
  const caustics = new THREE.WebGLRenderTarget(4, 4, { ...wave, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  const uCell = { value: new THREE.Vector2(1, 1) }
  const flat = { vertexShader: FULL_VERT, depthTest: false, depthWrite: false } as const
  const dents = Array.from({ length: DENTS }, () => new THREE.Vector4(0, 0, 0, 1))
  const step = new THREE.ShaderMaterial({ ...flat, fragmentShader: RIPPLE, uniforms: { ...shared, tWas: { value: null }, uCell, uDents: { value: dents }, uCount: { value: 0 }, uGain: { value: 1 } } })
  const shape = new THREE.ShaderMaterial({ ...flat, fragmentShader: SURFACE, uniforms: { ...shared, tRipple: { value: null }, uCell } })
  const net = new THREE.ShaderMaterial({ vertexShader: NET_VERT, fragmentShader: NET_FRAG, uniforms: shared, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor })
  const face = new THREE.ShaderMaterial({ ...flat, fragmentShader: FACE, uniforms: { ...shared, tRipple: shape.uniforms.tRipple, uCell } })
  const sheet = new THREE.Mesh(sheetGeometry(340, 250), net)
  sheet.frustumCulled = false
  const netScene = new THREE.Scene()
  netScene.add(sheet)
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), face)
  quad.frustumCulled = false
  quad.renderOrder = -10
  shared.tSurf.value = surface.texture
  shared.tCaus.value = caustics.texture
  return {
    ripples,
    surface,
    caustics,
    step,
    shape,
    netScene,
    quad,
    /** `w` by `h` metres of water. */
    resize(w: number, h: number) {
      const k = 512 / Math.max(w, h)
      const [x, y] = [Math.round(w * k), Math.round(h * k)]
      for (const t of [...ripples, surface]) t.setSize(x, y)
      caustics.setSize(x * 2, y * 2)
      uCell.value.set(1 / x, 1 / y)
    },
    dispose() {
      for (const t of [...ripples, surface, caustics]) t.dispose()
      for (const m of [step, shape, net, face]) m.dispose()
      sheet.geometry.dispose()
      quad.geometry.dispose()
    },
  }
}
