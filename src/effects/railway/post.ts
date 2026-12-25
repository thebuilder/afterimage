import * as THREE from "three"

/** From a linear HDR picture and its depth to the screen: a real lens, bloom, tone curve. */

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`
// Colour with the size of its blur disc, in pixels, signed: behind the focus is positive.
const COC_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform sampler2D tDepth; uniform vec2 uNF; uniform float uFocus; uniform float uLens;
varying vec2 vUv;
void main() {
  float z = texture2D(tDepth, vUv).r;
  float d = uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x));
  float c = uLens * (1.0 / uFocus - 1.0 / d);
  c = sign(c) * max(abs(c) - 0.5, 0.0);
  vec3 s = texture2D(tSrc, vUv).rgb;
  s /= max(1.0 - max(s.r, max(s.g, s.b)), 0.04);
  gl_FragColor = vec4(s, clamp(c, -18.0, 26.0));
}
`
const LENS_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tSrc, vUv);
  float R = abs(c.a);
  for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; R = max(R, -texture2D(tSrc, vUv + vec2(cos(a), sin(a)) * uTexel * 11.0).a); }
  if (R < 0.5) { gl_FragColor = vec4(c.rgb, 1.0); return; }
  vec3 s = c.rgb; float w = 1.0;
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.283;
  for (int i = 0; i < 44; i++) {
    float r = sqrt((float(i) + 0.5) / 44.0) * R; float a = float(i) * 2.39996 + j;
    vec4 q = texture2D(tSrc, vUv + vec2(cos(a), sin(a)) * r * uTexel);
    // A sharp thing never bleeds into the blur behind it.
    float k = q.a > c.a + 0.5 ? smoothstep(r - 1.5, r + 1.0, min(abs(q.a), abs(c.a) + 1.0)) : smoothstep(r - 1.5, r + 1.0, abs(q.a));
    s += q.rgb * k; w += k;
  }
  gl_FragColor = vec4(s / w, 1.0);
}
`
const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb
    + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(min(c * max(l - 1.5, 0.0) / max(l, 1e-4), vec3(8.0)), 1.0);
}
`
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.227027;
  c += (texture2D(tSrc, vUv + uDir * 1.3846).rgb + texture2D(tSrc, vUv - uDir * 1.3846).rgb) * 0.316216;
  c += (texture2D(tSrc, vUv + uDir * 3.2308).rgb + texture2D(tSrc, vUv - uDir * 3.2308).rgb) * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}
`
const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom;
uniform vec2 uRes; uniform vec2 uTexel; uniform float uTime; uniform float uFade; uniform vec3 uFadeCol;
varying vec2 vUv;
const vec3 LU = vec3(0.3, 0.59, 0.11);
vec3 tap(vec2 uv) { vec3 c = texture2D(tScene, uv).rgb; return c / (1.0 + dot(c, LU)); }
// Smooth the stairs along edges: blur a little along the edge, never across it.
vec3 smoothed(vec2 uv) {
  vec3 nw = tap(uv + uTexel * vec2(-1.0, -1.0)), ne = tap(uv + uTexel * vec2(1.0, -1.0)), sw = tap(uv + uTexel * vec2(-1.0, 1.0)), se = tap(uv + uTexel);
  vec3 o = tap(uv);
  float a = dot(nw, LU), b = dot(ne, LU), e = dot(sw, LU), f = dot(se, LU), m = dot(o, LU);
  float lo = min(m, min(min(a, b), min(e, f))), hi = max(m, max(max(a, b), max(e, f)));
  if (hi - lo > max(0.04, hi * 0.12)) {
    vec2 dir = vec2(-((a + b) - (e + f)), (a + e) - (b + f));
    dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + max((a + b + e + f) * 0.03, 0.008)), -4.0, 4.0) * uTexel;
    vec3 s1 = 0.5 * (tap(uv - dir * 0.1667) + tap(uv + dir * 0.1667));
    vec3 s2 = s1 * 0.5 + 0.25 * (tap(uv - dir * 0.5) + tap(uv + dir * 0.5));
    float l = dot(s2, LU);
    o = l < lo || l > hi ? s1 : s2;
  }
  return o / max(1.0 - dot(o, LU), 0.02);
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = smoothed(vUv) + texture2D(tBloom, vUv).rgb * 0.22;
  vec2 q = (vUv - vec2(0.55, 0.52)) * vec2(uRes.x / max(uRes.x, uRes.y), uRes.y / max(uRes.x, uRes.y));
  c *= 1.0 - 0.5 * smoothstep(0.32, 0.85, length(q) * 1.35);
  c = srgb(aces(c));
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (2.0 / 255.0);
  gl_FragColor = vec4(mix(uFadeCol, c, uFade), 1.0);
}
`

export function createLens(renderer: THREE.WebGLRenderer, near: number, far: number, fade: readonly [number, number, number]) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  quad.frustumCulled = false
  const scene = new THREE.Scene()
  scene.add(quad)
  const mats: THREE.ShaderMaterial[] = []
  const make = (frag: string, uniforms: Record<string, THREE.IUniform>) => {
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false })
    mats.push(m)
    return m
  }
  const target = (o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, ...o })
  const hdr = target({ samples: 4, depthBuffer: true, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) })
  const coc = target()
  const lens = target()
  const bloomA = target()
  const bloomB = target()
  const texel = { value: new THREE.Vector2() }
  const cocMat = make(COC_FRAG, { tSrc: { value: hdr.texture }, tDepth: { value: hdr.depthTexture }, uNF: { value: new THREE.Vector2(near, far) }, uFocus: { value: 30 }, uLens: { value: 100 } })
  const lensMat = make(LENS_FRAG, { tSrc: { value: coc.texture }, uTexel: texel })
  const brightMat = make(BRIGHT_FRAG, { tSrc: { value: lens.texture }, uTexel: texel })
  const blurMat = make(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = make(FINAL_FRAG, {
    tScene: { value: lens.texture },
    tBloom: { value: bloomA.texture },
    uRes: { value: new THREE.Vector2() },
    uTexel: texel,
    uTime: { value: 0 },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(...fade) },
  })
  let sh = 4
  const pass = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
    quad.material = mat
    renderer.setRenderTarget(rt)
    renderer.render(scene, cam)
  }
  return {
    hdr,
    resize(w: number, h: number) {
      const s = Math.min(1, Math.sqrt(2.0e6 / (w * h)))
      const sw = Math.max(4, Math.round(w * s))
      sh = Math.max(4, Math.round(h * s))
      for (const rt of [hdr, coc, lens]) rt.setSize(sw, sh)
      for (const rt of [bloomA, bloomB]) rt.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
      texel.value.set(1 / sw, 1 / sh)
      finalMat.uniforms.uRes.value.set(w, h)
    },
    async compile() {
      await Promise.all(
        mats.map((m) => {
          const q = new THREE.Mesh(quad.geometry, m)
          q.frustumCulled = false
          renderer.setRenderTarget(m === finalMat ? null : coc)
          return renderer.compileAsync(q, cam)
        })
      )
    },
    /** `aperture` is the blur of something infinitely far away, as a share of the picture's height times its distance. */
    finish(focus: number, aperture: number, time: number, shown: number) {
      cocMat.uniforms.uFocus.value = focus
      cocMat.uniforms.uLens.value = sh * aperture
      pass(cocMat, coc)
      pass(lensMat, lens)
      pass(brightMat, bloomA)
      for (const s of [1, 2.2]) {
        blurMat.uniforms.tSrc.value = bloomA.texture
        blurMat.uniforms.uDir.value.set(s / bloomA.width, 0)
        pass(blurMat, bloomB)
        blurMat.uniforms.tSrc.value = bloomB.texture
        blurMat.uniforms.uDir.value.set(0, s / bloomA.height)
        pass(blurMat, bloomA)
      }
      finalMat.uniforms.uTime.value = time
      finalMat.uniforms.uFade.value = shown
      pass(finalMat, null)
    },
    dispose() {
      hdr.depthTexture?.dispose()
      for (const rt of [hdr, coc, lens, bloomA, bloomB]) rt.dispose()
      for (const m of mats) m.dispose()
      quad.geometry.dispose()
    },
  }
}
