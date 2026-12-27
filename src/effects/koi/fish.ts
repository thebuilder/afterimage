import * as THREE from "three"
import { FULL_VERT } from "../ice/sky"
import { bodyGeometry, finGeometry } from "./body"
import { blotsOf, COAT_FRAG, FINS } from "./coat"
import { FIELD, JOINTS, LIGHT, SPINE } from "./light"
import type { Koi } from "./swim"

type Shared = Record<string, THREE.IUniform>

const BODY_VERT = /* glsl */ `
${SPINE}
attribute vec4 aKind; uniform float uGape;
varying vec3 vP; varying vec3 vN; varying vec3 vT; varying vec3 vR; varying vec2 vUv; varying vec4 vKind;
void main() {
  vec3 c, t, up, side; bones(position.x, c, t, up, side);
  // Feeding, the lips push forward and open to the surface.
  float lips = uGape * (1.0 - smoothstep(0.0, 0.035, position.x)) * step(aKind.x, 0.5);
  vP = c + (up * (position.y * (1.0 + 1.1 * lips) + 0.006 * lips) + side * position.z * (1.0 + 0.9 * lips) + t * 0.010 * lips) * uL;
  vN = t * normal.x + up * normal.y + side * normal.z;
  vT = t; vUv = uv;
  vec3 look = t * aKind.y + up * aKind.z + side * aKind.w;
  vR = look; vKind = aKind;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`

/** One light for skin and fin: a soft sun, the sky overhead, and what the bottom throws back. */
const LIT = /* glsl */ `
${LIGHT}
uniform vec3 uEye;
/** Turned away from the sky, a fish is lit by green water. */
vec3 lit(vec3 n, vec3 sun, vec3 sky, vec3 thin) {
  float d = dot(n, RAY);
  vec3 wrap = clamp((d + thin) / (1.0 + thin), 0.0, 1.0);
  return sun * wrap + sky * max(0.12 + 0.88 * n.y, 0.0) + (sun * vec3(0.030, 0.052, 0.034) + sky * vec3(0.10, 0.20, 0.14)) * (1.0 - n.y);
}
`

const BODY_FRAG = /* glsl */ `
${LIT}
uniform sampler2D tCoat; uniform float uShine; uniform float uL; uniform float uGape;
varying vec3 vP; varying vec3 vN; varying vec3 vT; varying vec3 vR; varying vec2 vUv; varying vec4 vKind;
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vP), t = normalize(vT);
  vec3 c; float gloss = 1.0, shine = uShine, wet = 0.0;
  vec3 thin = vec3(0.22, 0.12, 0.09);
  if (vKind.x < 0.5) {
    vec4 k = texture2D(tCoat, vUv);
    c = k.rgb * k.rgb;
    // The open mouth: dark within, its lip pale.
    c = mix(c, vec3(0.10, 0.030, 0.022), uGape * (1.0 - smoothstep(0.004, 0.011, vUv.x)));
    vec2 e = vec2(1.0 / 1024.0, 1.0 / 512.0);
    float hx = texture2D(tCoat, vUv + vec2(e.x, 0.0)).a - texture2D(tCoat, vUv - vec2(e.x, 0.0)).a;
    float hy = texture2D(tCoat, vUv + vec2(0.0, e.y)).a - texture2D(tCoat, vUv - vec2(0.0, e.y)).a;
    vec3 b = normalize(cross(n, t));
    n = normalize(n - (t * hx + b * hy) * 1.9);
    gloss = 0.7 + 0.6 * k.a;
  } else if (vKind.x < 1.5) {
    float r = dot(normalize(vN), normalize(vR));
    vec3 iris = mix(vec3(0.42, 0.27, 0.07), vec3(0.75, 0.58, 0.24), smoothstep(0.34, 0.5, r));
    c = mix(iris, vec3(0.004), smoothstep(0.52, 0.56, r));
    c = mix(vec3(0.03, 0.025, 0.02), c, smoothstep(0.22, 0.34, r));
    thin = vec3(0.1); wet = 1.0; shine = 0.0;
  } else {
    c = texture2D(tCoat, vUv).rgb; c = mix(c * c, vec3(0.62, 0.42, 0.26), 0.55); shine = 0.0;
  }
  vec3 sun = sunAt(vP, 0.018, 0.60), sky = skyAt(vP);
  // Round in the water: the flanks see the dark bottom, not the sky, and go green.
  float over = beneath(vP); sun *= 1.0 - 0.70 * over; sky *= 1.0 - 0.75 * over;
  float round_ = smoothstep(-0.15, 0.92, normalize(vN).y);
  c *= mix(vec3(0.40, 0.52, 0.42), vec3(1.0), round_);
  vec3 o = c * lit(n, sun, sky, thin);
  // A metallic coat gives back more of what it is shown, in its own colour.
  vec3 h = normalize(RAY + v);
  float nh = max(dot(n, h), 0.0), fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  o += sun * (pow(nh, 60.0) * (0.10 + 0.50 * shine) * mix(vec3(1.0), c, 0.35 + 0.4 * shine) + pow(nh, 260.0) * (0.30 + 0.6 * shine)) * gloss;
  o += sky * mix(vec3(1.0), c, 0.6 * shine) * (0.10 * fres + shine * 0.30 * smoothstep(0.80, 1.0, n.y));
  o += (sun * 6.0 * smoothstep(0.985, 0.996, nh) + sky * 0.9 * smoothstep(0.93, 0.97, dot(reflect(-v, normalize(vN)), normalize(vec3(0.35, 1.0, 0.1))))) * wet;
  gl_FragColor = vec4(through(o, vP, 1.9), max(-vP.y, 0.0));
}`

/** How fins move, shared with their shadow. `uPose`: scull, how wide the breast fins are held, how high the back fin, how far the tail is turned over. */
const FIN_MOVE = /* glsl */ `
${SPINE}
attribute vec4 aHinge; attribute float aSide;
uniform vec4 uPose; uniform float uStroke;
vec3 finned(out float kind) {
  kind = aHinge.w; vec3 p = position, h = aHinge.xyz; float u = uv.x, v = uv.y;
  if (kind < 1.5) {
    float own = uPose.x + aSide * 0.9 + kind * 1.3;
    float wide = kind < 0.5 ? uPose.y : 0.55 + 0.25 * uPose.y;
    // Folded, the whole fan closes and lies along the flank; the tips always come last.
    float turn = (wide - 1.0) * 0.95 + 0.30 * wide * sin(own - v * 0.9);
    float a = turn * aSide * (0.55 + 0.45 * v);
    p.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * vec2(p.x, p.z);
    p.z *= mix(0.80, 1.0, wide);
    p.y += v * v * (0.030 * cos(own - v * 1.6 - u * 1.2) - 0.012) + 0.010 * v * sin(u * 9.0 + own);
  } else if (kind < 2.5 || kind > 3.5) {
    float lean = (kind < 2.5 ? 0.95 - 0.60 * uPose.z : 0.5) + 0.22 * sin(uPose.x * 0.6 + h.x * 16.0) + 0.16 * v * sin(uStroke - h.x * 9.0);
    p = vec3(p.x * (1.4 - 0.4 * uPose.z), p.y * cos(lean), abs(p.y) * sin(lean));
  } else {
    // The tail is upright in life; from above one sees it turned over by the water, one lobe each way.
    float f = u * 2.0 - 1.0, grow = 0.62 + 0.38 * smoothstep(0.0, 0.55, v);
    float turn = (uPose.w + 0.18 * sin(uStroke - 5.4 - v)) * grow;
    float y = p.y;
    p.y = y * cos(turn) + 0.012 * v * sin(uStroke - 6.0 + f * 2.6);
    // One lobe folds under a little, never the same one for long.
    y *= 1.0 - 0.26 * v * smoothstep(0.0, 0.6, f * sin(uPose.x * 0.23 + 1.0));
    p.z = y * sin(turn) + v * v * 0.030 * sin(uStroke - 5.6 - v * 1.2 + abs(f) * 0.7);
  }
  p += h;
  vec3 c, t, up, side; bones(p.x, c, t, up, side);
  return c + (up * p.y + side * p.z) * uL;
}
`
const FIN_VERT = /* glsl */ `
${FIN_MOVE}
varying vec3 vP; varying vec2 vUv; varying float vFin; varying float vAlong;
void main() { vP = finned(vFin); vUv = uv; vAlong = aHinge.x; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`

const FIN_FRAG = /* glsl */ `
${LIT}
uniform vec3 uRoot; uniform vec3 uTip; uniform float uInk; uniform float uSeed; uniform float uShine; uniform sampler2D tCoat;
varying vec3 vP; varying vec2 vUv; varying float vFin; varying float vAlong;
void main() {
  float u = vUv.x, v = vUv.y;
  float many = vFin < 0.5 ? 15.0 : vFin < 1.5 ? 9.0 : vFin < 2.5 ? 20.0 : vFin < 3.5 ? 19.0 : 7.0;
  // Rays: jointed rods that split in two and again before the edge.
  float x = u * many + (nz(vec2(u * 0.7 + uSeed, v * 0.12)).x - 0.5) * 0.7;
  float w1 = fwidth(x) + 1e-4;
  float one = abs(fract(x) - 0.5) * 2.0;
  float fork = smoothstep(0.40, 0.95, v) * 0.52;
  float d = abs(one - fork);
  float thick = mix(0.30, 0.13, v);
  float ray = 1.0 - smoothstep(thick, thick + 0.16 + w1 * 1.6, d);
  ray = mix(ray, 0.32, smoothstep(0.30, 0.75, w1));
  float joints = 0.82 + 0.18 * smoothstep(0.2, 0.6, abs(fract(v * 15.0 + floor(x) * 0.37) - 0.5) * 2.0);
  // A soft edge, a little worn between the rays.
  float worn = 0.955 - 0.05 * (1.0 - ray) - 0.05 * nz(vec2(u * 2.3 + uSeed, vFin * 0.21)).w;
  float px = fwidth(v) + 1e-4;
  float cover = 1.0 - smoothstep(worn - px, worn + px, v);
  float sides = min(u, 1.0 - u);
  cover *= smoothstep(0.0, fwidth(u) * 1.5 + 1e-4, sides);
  if (cover < 0.01) discard;
  vec3 c = mix(uRoot, uTip, smoothstep(0.02, 0.52, v + (nz(vec2(u * 0.9, v * 0.3) + uSeed).x - 0.5) * 0.45));
  // The back fin takes up the colour it stands on.
  if (vFin > 1.5 && vFin < 2.5) { vec3 k = texture2D(tCoat, vec2(vAlong / 0.83, 0.5)).rgb; c = mix(k * k, uTip, 0.10 + 0.55 * v); }
  if (vFin > 2.5 && vFin < 3.5) { vec3 k = texture2D(tCoat, vec2(0.96, 0.5)).rgb; c = mix(k * k, c, smoothstep(0.05, 0.70, v + (ray - 0.5) * -0.12)); }
  // Black that runs out along some of the rays.
  float streak = smoothstep(0.52, 0.62, nz(vec2(u * 1.7 + uSeed * 3.0, v * 0.05 + vFin * 0.3)).x + 0.10 - v * 0.16);
  c = mix(c, vec3(0.012), uInk * streak * (1.0 - smoothstep(0.55, 0.95, v)) * 0.9);
  float skin = mix(0.74, 0.13, smoothstep(0.0, 0.62, v));
  if (vFin > 2.5 && vFin < 3.5) skin = mix(0.98, 0.26, smoothstep(0.12, 0.85, v));
  if (vFin > 1.5 && vFin < 2.5) { skin = max(skin, 0.45); ray *= 0.8; }
  float a = cover * clamp(skin + ray * mix(0.42, 0.26, v * v) * joints, 0.0, 0.95);
  // The leading ray is a stout one.
  float lead = 1.0 - smoothstep(0.012, 0.03, vFin < 2.5 || vFin > 3.5 ? u : sides);
  a = mix(a, 0.92 * cover, lead * (1.0 - 0.5 * v));

  vec3 fx = dFdx(vP), fy = dFdy(vP);
  vec3 n = normalize(cross(fx, fy)); if (n.y < 0.0) n = -n;
  vec3 v3 = normalize(uEye - vP);
  vec3 sun = sunAt(vP, 0.03, 0.60), sky = skyAt(vP);
  // Sun on it and sun through it, both.
  float d1 = abs(dot(n, RAY));
  vec3 o = c * (sun * (0.30 + 0.62 * d1) * (0.72 + 0.42 * ray) + sky * 0.95);
  o += sun * pow(max(dot(n, normalize(RAY + v3)), 0.0), 30.0) * (0.10 + 0.35 * uShine) * (0.5 + 0.5 * ray);
  gl_FragColor = vec4(through(o, vP, 1.9), a);
}`

const CAST_FRAG = "varying float vY; varying float vFin; void main() { if (vFin > 0.5 && mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) > 0.5) discard; gl_FragColor = vec4(vY, 0.0, 0.0, 1.0); }"
const cast = (head: string, body: string) => /* glsl */ `
${FIELD} ${head}
varying float vY; varying float vFin;
void main() { ${body} vY = p.y; gl_Position = vec4(onField(entry(p)) * 2.0 - 1.0, clamp(0.5 - p.y * 0.5, 0.0, 1.0) * 2.0 - 1.0, 1.0); }`
const BODY_CAST = cast(SPINE, "vec3 c, t, up, side; bones(position.x, c, t, up, side); vec3 p = c + (up * position.y + side * position.z) * uL; vFin = 0.0;")
const FIN_CAST = cast(FIN_MOVE, "float kind; vec3 p = finned(kind); vFin = 1.0;")

/** The koi: bodies, fins and the shadows of both. `paint` draws their coats, once. */
export function createFish(shared: Shared, most: number) {
  const [body, fins] = [bodyGeometry(), finGeometry()]
  const scene = new THREE.Group()
  const shadows = new THREE.Group()
  const materials: THREE.Material[] = []
  const slots = Array.from({ length: most }, () => {
    const coat = new THREE.WebGLRenderTarget(1024, 512, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4, wrapT: THREE.RepeatWrapping })
    const own = {
      ...shared,
      uSpine: { value: new Float32Array(JOINTS * 4) },
      uL: { value: 1 },
      tCoat: { value: coat.texture },
      uShine: { value: 0 },
      uPose: { value: new THREE.Vector4() },
      uStroke: { value: 0 },
      uRoot: { value: new THREE.Vector3() },
      uTip: { value: new THREE.Vector3() },
      uInk: { value: 0 },
      uSeed: { value: 0 },
      uGape: { value: 0 },
    }
    const meshes: THREE.Mesh[] = []
    const add = (g: THREE.BufferGeometry, group: THREE.Group, order: number, options: THREE.ShaderMaterialParameters) => {
      const m = new THREE.ShaderMaterial({ uniforms: own, ...options })
      const mesh = new THREE.Mesh(g, m)
      mesh.frustumCulled = false
      mesh.renderOrder = order
      group.add(mesh)
      materials.push(m)
      meshes.push(mesh)
      return mesh
    }
    add(body, scene, 1, { vertexShader: BODY_VERT, fragmentShader: BODY_FRAG })
    // Colour is laid over; the depth kept in alpha stays what it was.
    const over = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const
    const fin = add(fins, scene, 10, { vertexShader: FIN_VERT, fragmentShader: FIN_FRAG, ...over })
    add(body, shadows, 0, { vertexShader: BODY_CAST, fragmentShader: CAST_FRAG, side: THREE.DoubleSide })
    add(fins, shadows, 0, { vertexShader: FIN_CAST, fragmentShader: CAST_FRAG, side: THREE.DoubleSide })
    return { coat, own, meshes, fin, painted: -1 }
  })
  const paintMat = new THREE.ShaderMaterial({
    vertexShader: FULL_VERT,
    fragmentShader: COAT_FRAG,
    uniforms: { tN: shared.tN, uCoat: { value: 0 }, uSeed: { value: 0 }, uBlots: { value: blotsOf(0).map((b) => new THREE.Vector4(...b)) } },
    depthTest: false,
    depthWrite: false,
  })
  return {
    scene,
    shadows,
    paintMat,
    sample: slots[0].coat,
    paint(koi: readonly Koi[], draw: (m: THREE.Material, to: THREE.WebGLRenderTarget) => void) {
      koi.forEach((f, i) => {
        const s = slots[i]
        if (s.painted === f.coat) return
        s.painted = f.coat
        const u = paintMat.uniforms
        u.uCoat.value = f.coat
        u.uSeed.value = 0.37 * f.coat + 0.11
        u.uBlots.value = blotsOf(f.coat).map((b) => new THREE.Vector4(...b))
        draw(paintMat, s.coat)
        const [root, tip, ink] = FINS[f.coat]
        s.own.uRoot.value.set(...root)
        s.own.uTip.value.set(...tip)
        s.own.uInk.value = ink
        s.own.uSeed.value = u.uSeed.value
        s.own.uShine.value = f.coat === 3 ? 1 : f.coat === 4 ? 0.9 : f.coat === 5 || f.coat === 7 ? 0.25 : 0.08
      })
    },
    pose(koi: readonly Koi[]) {
      slots.forEach((s, i) => {
        const f = koi[i]
        for (const m of s.meshes) m.visible = !!f
        if (!f) return
        s.own.uSpine.value.set(f.drawn)
        s.own.uL.value = f.len
        s.own.uGape.value = f.gape
        s.own.uStroke.value = f.stroke
        // The tail lies over to one side, further when the eye would otherwise catch it edge on.
        const lean = i % 2 ? -1 : 1
        s.own.uPose.value.set(f.scull, Math.max(0.05, f.spread * (0.72 + 0.28 * Math.sin(i * 2.6 + f.scull * 0.13))), f.spread, lean * (0.98 + 0.10 * Math.sin(f.scull * 0.3 + i) + 0.34 * Math.max(0, -lean * Math.cos(f.heading))))
        // Fins of the deepest fish first.
        s.fin.renderOrder = 10 + f.y
      })
    },
    dispose() {
      for (const s of slots) s.coat.dispose()
      for (const m of materials) m.dispose()
      paintMat.dispose()
      body.dispose()
      fins.dispose()
    },
  }
}
