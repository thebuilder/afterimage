import * as THREE from "three"
import { BACK_Z, FRONT_Z, HALF_X, WATER_Y } from "./layout"
import type { Ground } from "./ground"
import { NOISE, SQUEEZE } from "./look"

/** The painted sky behind the table, the water, and the fall that feeds it. */
export function buildSetting(scene: THREE.Scene, ground: Ground) {
  const time = { value: 0 }
  const mats: THREE.Material[] = []

  // ---- Backdrop: sky, clouds and two ranges of far hills, painted on a curved board.
  const sky = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: "varying vec3 vP; varying vec2 vUv; void main() { vP = position; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      varying vec3 vP; varying vec2 vUv;
      ${NOISE}
      float fbm(vec2 p) { float a = 0.0, w = 0.5; for (int i = 0; i < 6; i++) { a += w * tn(p); p = p * 2.03 + 11.7; w *= 0.5; } return a; }
      float crest(float x, float s) { float a = 0.0, w = 0.5; for (int i = 0; i < 5; i++) { float n = 1.0 - abs(tn(vec2(x * s, float(i) * 7.3)) * 2.0 - 1.0); a += w * n; s *= 2.1; w *= 0.5; } return a; }
      void main() {
        float x = atan(vP.x, -vP.z) * 26.0, y = (vP.y + 16.5) * 1.7;
        vec3 c = mix(vec3(0.60, 0.76, 0.88), vec3(0.17, 0.40, 0.72), smoothstep(2.0, 24.0, y));
        vec2 q = vec2(x * 0.11, y * 0.24 + 0.15 * sin(x * 0.1));
        float cl = fbm(q + 3.0), under = fbm(q + vec2(-0.25, 0.42) + 3.0);
        float k = smoothstep(0.50, 0.72, cl) * smoothstep(3.0, 9.0, y);
        c = mix(c, mix(vec3(0.62, 0.68, 0.78), vec3(1.05, 1.02, 0.97), smoothstep(-0.10, 0.16, cl - under + 0.05)), k * 0.92);
        float a = 3.0 + 9.5 * crest(x + 40.0, 0.045), b = 1.5 + 7.5 * crest(x + 9.0, 0.075);
        float f = fbm(vec2(x * 0.7, y * 0.9 + x * 0.35)), g = fbm(vec2(x * 0.6 - y * 0.5, y * 0.4));
        vec3 far = mix(vec3(0.38, 0.52, 0.70), vec3(0.62, 0.70, 0.80), smoothstep(0.35, 0.65, f));
        far = mix(far, vec3(0.93, 0.95, 0.99), smoothstep(6.4, 8.8, y + (f - 0.5) * 5.0) * smoothstep(0.38, 0.52, g + 0.12));
        far = mix(vec3(0.60, 0.74, 0.86), far, smoothstep(1.0, 9.0, y) * 0.75 + 0.12);
        c = mix(c, far, smoothstep(-0.06, 0.06, a - y));
        vec3 close = mix(vec3(0.13, 0.25, 0.25), vec3(0.36, 0.49, 0.34), 0.3 + 0.5 * smoothstep(0.3, 0.68, fbm(vec2(x * 0.9 + y * 0.7, y * 1.3 - x * 0.2)))); close *= 0.9 + 0.2 * tn(vec2(x * 7.0, y * 7.0));
        close = mix(vec3(0.52, 0.66, 0.72), close, smoothstep(-2.0, 6.0, y) * 0.75 + 0.2);
        c = mix(c, close, smoothstep(-0.05, 0.05, b - y));
        c *= 0.985 + 0.03 * tn(vP.xy * 3.0);
        gl_FragColor = vec4(c * 0.92, 1.0);
        ${SQUEEZE}
      }`,
  })
  mats.push(sky)
  const board = new THREE.Mesh(new THREE.CylinderGeometry(46, 46, 60, 96, 1, true, Math.PI - 1.25, 2.5), sky)
  board.position.set(0, 14, 24)
  board.updateMatrixWorld()
  scene.add(board)
  board.layers.enable(1)

  // ---- The lake and the river.
  const bed = new Float32Array(256 * 160)
  for (let j = 0; j < 160; j++) for (let i = 0; i < 256; i++) bed[j * 256 + i] = ground.height(-HALF_X + (2 * HALF_X * (i + 0.5)) / 256, BACK_Z + ((FRONT_Z - BACK_Z) * (j + 0.5)) / 160)
  const depth = new THREE.DataTexture(bed, 256, 160, THREE.RedFormat, THREE.FloatType)
  depth.needsUpdate = true
  const mirror = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, samples: 2 })
  const flip = new THREE.Matrix4()
  const water = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { tMirror: { value: mirror.texture }, tBed: { value: depth }, uFlip: { value: flip }, uTime: time, uSun: { value: new THREE.Vector3() } },
    vertexShader: "varying vec3 vP; varying vec4 vM; uniform mat4 uFlip; void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; vM = uFlip * vec4(vP, 1.0); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }",
    fragmentShader: /* glsl */ `
      varying vec3 vP; varying vec4 vM; uniform sampler2D tMirror; uniform sampler2D tBed; uniform float uTime; uniform vec3 uSun;
      ${NOISE}
      float bed(vec2 p) {
        vec2 u = (p - vec2(${(-HALF_X).toFixed(1)}, ${BACK_Z.toFixed(1)})) / vec2(${(HALF_X * 2).toFixed(1)}, ${(FRONT_Z - BACK_Z).toFixed(1)}) * vec2(256.0, 160.0) - 0.5;
        ivec2 i = ivec2(floor(u)); vec2 f = fract(u);
        return mix(mix(texelFetch(tBed, i, 0).r, texelFetch(tBed, i + ivec2(1, 0), 0).r, f.x), mix(texelFetch(tBed, i + ivec2(0, 1), 0).r, texelFetch(tBed, i + ivec2(1, 1), 0).r, f.x), f.y);
      }
      float swell(vec2 p) {
        float run = smoothstep(-2.0, -6.0, p.y) + 0.35 * smoothstep(6.4, 7.6, p.y);
        return tn(p * 3.2 + vec2(uTime * 0.25, -uTime * 0.3)) * 0.5 + tn(p * 7.5 + vec2(-uTime * 0.35, uTime * 0.28)) * 0.26 + run * 0.7 * tn(p * vec2(6.0, 2.6) + vec2(0.0, -uTime * 2.2))
          + tn(mat2(0.8, 0.6, -0.6, 0.8) * p * 15.0 + vec2(uTime * 0.5, uTime * 0.3)) * 0.14 + tn(mat2(0.6, -0.8, 0.8, 0.6) * p * 27.0 - uTime * 0.6) * 0.06;
      }
      void main() {
        float d = max(vP.y - bed(vP.xz), 0.0);
        vec2 e = vec2(0.03, 0.0); float s = swell(vP.xz);
        vec2 g = vec2(swell(vP.xz + e) - s, swell(vP.xz + e.yx) - s) / e.x;
        float ripple = 0.028 + 0.05 * smoothstep(-3.0, -7.0, vP.z) + 0.02 * smoothstep(6.6, 7.8, vP.z);
        vec3 n = normalize(vec3(-g.x * ripple, 1.0, -g.y * ripple));
        vec3 v = normalize(cameraPosition - vP);
        float F = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0); F = min(F * 1.7 + 0.10, 1.0);
        vec3 r = texture2D(tMirror, clamp(vM.xy / vM.w + n.xz * vec2(0.06, 0.13), 0.001, 0.999)).rgb;
        r /= max(1.0 - max(r.r, max(r.g, r.b)), 0.04);
        vec3 deep = mix(vec3(0.16, 0.38, 0.32), vec3(0.006, 0.085, 0.115), smoothstep(0.02, 0.55, d + 0.10 * (tn(vP.xz * 1.6) - 0.5)));
        vec3 h = normalize(v + uSun);
        vec3 c = mix(deep, r, F) + vec3(1.0, 0.93, 0.8) * 5.0 * pow(max(dot(n, h), 0.0), 900.0);
        float a = mix(0.25, 0.94, smoothstep(0.0, 0.42, d + smoothstep(9.0, 9.8, vP.z)));
        // White water in the gorge and a thin lip along the shore.
        float run = smoothstep(-3.5, -7.5, vP.z);
        float foam = smoothstep(0.50, 1.02, tn(vP.xz * vec2(9.0, 4.0) + vec2(0.0, -uTime * 3.0)) * 0.6 + tn(vP.xz * vec2(21.0, 9.0) + vec2(0.0, -uTime * 4.0)) * 0.25 + tn(vP.xz * vec2(43.0, 27.0) + vec2(0.0, -uTime * 5.0)) * 0.15 + 0.24 * smoothstep(-6.6, -8.7, vP.z)) * run;
        foam = max(foam, smoothstep(0.055, 0.015, d + 0.03 * (s - 0.5)) * 0.45 * smoothstep(9.75, 9.2, vP.z));
        c = mix(c, vec3(0.86, 0.93, 0.95), foam); a = max(a, foam);
        gl_FragColor = vec4(c, max(a, F));
        ${SQUEEZE}
      }`,
  })
  mats.push(water)
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(16, 19.1).rotateX(-Math.PI / 2), water)
  sheet.position.set(1.5, WATER_Y, 0.57)
  scene.add(sheet)

  // Its cut end at the front of the table: clear resin, poured in layers over the bed.
  const resin = new THREE.ShaderMaterial({
    transparent: true,
    vertexShader: "varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      varying vec3 vP; ${NOISE}
      void main() {
        float d = ${WATER_Y.toFixed(3)} - vP.y;
        float glint = tn(vec2(vP.x * 2.4 + d * 3.0, d * 5.0));
        vec3 c = mix(vec3(0.03, 0.17, 0.19), vec3(0.004, 0.045, 0.06), smoothstep(0.0, 0.5, d + (glint - 0.5) * 0.3));
        c += vec3(0.16, 0.28, 0.28) * smoothstep(0.05, 0.0, d) + vec3(0.03, 0.07, 0.07) * smoothstep(0.012, 0.0, abs(d - 0.2 - 0.02 * glint));
        c += vec3(0.10, 0.14, 0.14) * smoothstep(0.62, 0.9, tn(vec2(vP.x * 1.1 - d * 1.6, 3.0)));
        gl_FragColor = vec4(c, 0.93);
        ${SQUEEZE}
      }`,
  })
  mats.push(resin)
  const face: number[] = []
  for (let i = 0; i < 160; i++) {
    const [x0, x1] = [-6.5 + i * 0.1, -6.4 + i * 0.1]
    const [y0, y1] = [x0, x1].map((x) => Math.min(ground.height(x, FRONT_Z), WATER_Y))
    if (y0 >= WATER_Y && y1 >= WATER_Y) continue
    const z = FRONT_Z + 0.125
    face.push(x0, y0, z, x1, y1, z, x0, WATER_Y, z, x1, y1, z, x1, WATER_Y, z, x0, WATER_Y, z)
  }
  const pane = new THREE.BufferGeometry()
  pane.setAttribute("position", new THREE.Float32BufferAttribute(face, 3))
  scene.add(new THREE.Mesh(pane, resin))

  // ---- The fall: down the crag at the head of the gorge.
  const top = { x: 2.1, z: -9.8 }
  const path: THREE.Vector3[] = []
  for (let i = 0; i <= 60; i++) {
    const z = top.z + (i / 60) * 1.25
    const x = 1.6 + 0.9 * Math.sin(z * 0.42 + 0.6) - 0.12 * z
    path.push(new THREE.Vector3(x, Math.max(ground.height(x, z) + 0.05, WATER_Y + 0.01), z))
  }
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  let run = 0
  path.forEach((p, i) => {
    if (i) run += p.distanceTo(path[i - 1])
    for (let k = 0; k <= 6; k++) {
      const o = (k / 6 - 0.5) * (0.55 + 0.45 * (i / 60))
      const y = Math.max(ground.height(p.x + o, p.z) + 0.045, WATER_Y + 0.012)
      pos.push(p.x + o, Math.min(y, p.y + 0.12), p.z)
      uv.push(k / 6, run)
      if (i < 60 && k < 6) idx.push(i * 7 + k, (i + 1) * 7 + k, i * 7 + k + 1, i * 7 + k + 1, (i + 1) * 7 + k, (i + 1) * 7 + k + 1)
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  const white = new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    uniforms: { uTime: time },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform float uTime; ${NOISE}
      void main() {
        float a = tn(vec2(vUv.x * 9.0, vUv.y * 1.6 - uTime * 3.2)), b = tn(vec2(vUv.x * 22.0 + 5.0, vUv.y * 3.5 - uTime * 4.6));
        float edge = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
        float k = smoothstep(0.25, 0.6, a * 0.6 + b * 0.4 + edge * 0.35 - 0.12);
        gl_FragColor = vec4(mix(vec3(0.42, 0.62, 0.68), vec3(1.0, 1.05, 1.08), b * 0.6 + a * 0.4), k * edge);
        ${SQUEEZE}
      }`,
  })
  mats.push(white)
  scene.add(new THREE.Mesh(g, white))

  const eye = new THREE.PerspectiveCamera()
  eye.layers.set(1)
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
  const target = new THREE.Vector3()
  return {
    time,
    water,
    sheet,
    resize(w: number, h: number) {
      mirror.setSize(Math.max(8, Math.round(w * 0.5)), Math.max(8, Math.round(h * 0.5)))
    },
    /** What the lake sees, from the eye's own reflection. */
    reflect(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, look: THREE.Vector3) {
      eye.fov = camera.fov
      eye.aspect = camera.aspect
      eye.near = camera.near
      eye.far = camera.far
      eye.position.set(camera.position.x, 2 * WATER_Y - camera.position.y, camera.position.z)
      eye.up.set(0, -1, 0)
      eye.lookAt(target.set(look.x, 2 * WATER_Y - look.y, look.z))
      eye.updateProjectionMatrix()
      eye.updateMatrixWorld()
      flip.multiplyMatrices(bias, eye.projectionMatrix).multiply(eye.matrixWorldInverse)
      renderer.setRenderTarget(mirror)
      renderer.clear()
      renderer.render(scene, eye)
    },
    dispose() {
      for (const m of mats) m.dispose()
      depth.dispose()
      mirror.dispose()
    },
  }
}
