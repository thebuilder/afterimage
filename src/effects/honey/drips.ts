import * as THREE from "three"
import { SHAPE_GLSL } from "./shape"
import { LIGHT_GLSL } from "./table"
import { NOISE_GLSL } from "./noise"

/**
 * Runs that have crept down the front of the stack and nearly stopped. A
 * height field cannot hold a round drop on a wall, so these are solid drops of
 * their own: each follows the crust it hangs on, thins on the way down and
 * ends in a bead, or spreads where it meets the puddle.
 */

/** Where it starts along the front, how wide, and how low it has come when you find it. */
const RUNS: [number, number, number][] = [
  [-3.55, 0.17, 4.35],
  [-2.5, 0.24, 2.75],
  [-1.35, 0.36, 0.98],
  [0.45, 0.22, 1.95],
]
const EDGE = 5.42
const FOOT = 0.98
export const RUN_N = RUNS.length
export const RUN_S = 64

/** One row a run, one texel a step down it, edge to plate: the line it follows, a little proud of the crust. */
export const RUN_FRAG = /* glsl */ `
varying vec2 vUv;
uniform vec3 uRuns[${RUN_N}];
${NOISE_GLSL}
${SHAPE_GLSL}
float wall(float x, float y) {
  float z = 7.1;
  for (int i = 0; i < 130; i++) { if (dish(vec2(x, z)) >= y) break; z -= 0.025; }
  return z;
}
void main() {
  vec3 R = uRuns[int(gl_FragCoord.y)];
  float s = (gl_FragCoord.x - 0.5) / ${(RUN_S - 1).toFixed(1)};
  float lip = max(1.0 - s / 0.16, 0.0);
  float y = mix(5.42, ${FOOT}, max(s - 0.16, 0.0) / 0.84);
  float x = R.x + 0.13 * sin(y * 1.3 + R.x * 5.0) + 0.05 * sin(y * 3.1 + R.x);
  // Honey bridges what is rough and hangs across the gap between the waffles.
  float z = 0.07;
  for (int i = -4; i <= 4; i++) { float w = wall(x, clamp(y + float(i) * 0.15, 1.05, 5.42)); z += w / 9.0; }
  float r = R.y * 0.75;
  z += r * 0.12;
  // It comes over the edge from the top, and sinks back into the honey there.
  if (lip > 0.0) { z -= 0.95 * lip; y = mix(y, max(dish(vec2(x, z)), y) - r * 0.6, smoothstep(0.0, 0.5, lip)); }
  gl_FragColor = vec4(x, y, z, 1.0);
}
`

const VERT = /* glsl */ `
uniform sampler2D tRuns; uniform vec3 uRuns[${RUN_N}]; uniform vec2 uGrow[${RUN_N}]; // how low it is now, how swollen
varying vec3 vW; varying vec3 vN; varying float vR; varying float vS; varying vec2 vA;
vec4 at(float s, int k) {
  s = clamp(s, 0.0, 1.0);
  float end = 0.16 + 0.84 * (${EDGE} - uGrow[k].x) / ${(EDGE - FOOT).toFixed(2)};
  float c = clamp(s * end, 0.0, 0.9999) * ${(RUN_S - 1).toFixed(1)}, f = fract(c);
  vec3 p = mix(texelFetch(tRuns, ivec2(int(c), k), 0).xyz, texelFetch(tRuns, ivec2(int(c) + 1, k), 0).xyz, f);
  float w = uRuns[k].y, x0 = uRuns[k].x, left = (1.0 - s) * end / 0.84 * ${(EDGE - FOOT).toFixed(2)};
  float lip = max(1.0 - s * end / 0.16, 0.0), swell = uGrow[k].y;
  float r = w * (0.74 + 0.75 * exp(-(${EDGE} - p.y) * 1.9) + 0.12 * sin(p.y * 2.3 + x0 * 9.0) + swell * (0.35 + 0.25 * sin(p.y * 1.7 + x0))) * (1.0 - 0.25 * lip);
  // Free, it hangs in a bead. Once it is down it spreads into the puddle instead.
  float down = smoothstep(1.35, 1.0, uGrow[k].x);
  float b = (left - w * 1.25) / (w * 1.5);
  float bead = mix(r, w * (1.32 + 0.3 * swell), exp(-b * b)) * sqrt(clamp(1.0 - pow(1.0 - min(left / (w * 1.3), 1.0), 2.0), 0.0, 1.0));
  return vec4(p, max(mix(bead, r + 0.55 * w * exp(-left * 3.0), down), 0.002));
}
void main() {
  float s = position.x / ${(RUN_S - 1).toFixed(1)}, a = position.y, e = 1.0 / ${(RUN_S - 1).toFixed(1)}; int k = int(position.z);
  vec4 c = at(s, k), u = at(s - e, k), d = at(s + e, k), u4 = at(s - 5.0 * e, k), d4 = at(s + 5.0 * e, k);
  vec3 T = normalize(d4.xyz - u4.xyz + vec3(0.0, -1e-4, 0.0));
  vec3 A = normalize(vec3(1.0, 0.0, 0.0) - T * T.x), B = cross(A, T);
  // A flat sheet at the rim, drawn together into a round run below it.
  float fl = mix(0.86, 0.30, exp(-max(${EDGE} - c.y, 0.0) * 1.9));
  vec3 o = A * cos(a) + B * sin(a) * fl;
  float slope = (d.w - u.w) / max(length(d.xyz - u.xyz), 1e-3);
  vW = c.xyz + o * c.w; vR = c.w; vA = vec2(cos(a), c.y); vS = s * (${EDGE} - uGrow[k].x + 0.8);
  vN = normalize(A * cos(a) * fl + B * sin(a) - T * slope);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`
const FRAG = /* glsl */ `
varying vec3 vW; varying vec3 vN; varying float vR; varying float vS; varying vec2 vA;
uniform sampler2D tBack; uniform vec2 uRes;
${NOISE_GLSL}
${LIGHT_GLSL}
void main() {
  vec3 v = normalize(cameraPosition - vW), n = normalize(vN);
  float c0 = max(dot(n, v), 0.0), edge = 1.0 - c0;
  // Depth and lens go by the round of the drop alone, so bumps in the crust do not show as rings.
  float round1 = sqrt(max(1.0 - vA.x * vA.x, 0.0));
  float L = 2.0 * vR * min(c0 + 0.15, round1);
  vec3 back = textureLod(tBack, clamp(gl_FragCoord.xy / uRes - vec2(vA.x * 0.020, 0.010 + 0.012 * n.y), 0.002, 0.998), 0.0).rgb;
  vec2 lu = domUV(vW.xz + vec2(0.0, vR)), e = vec2(0.006, 0.0);
  float s = gobo(vW) * 0.25 * (textureLod(tLook, lu + e, 0.0).a + textureLod(tLook, lu - e, 0.0).a + textureLod(tLook, lu + e.yx, 0.0).a + textureLod(tLook, lu - e.yx, 0.0).a);
  vec3 c = back * exp(-AMBER * L * 0.9) * 1.15;
  // Light that came in from above and behind gathers low in the drop.
  float low = smoothstep(0.55, -0.95, n.y);
  c += vec3(1.0, 0.31, 0.008) * (0.04 + 0.40 * vA.x * vA.x + 0.30 * low + 0.60 * s * max(n.y, 0.0)) * (1.0 - exp(-L * 4.0));
  c *= 1.0 - 0.35 * smoothstep(0.72, 1.0, edge);
  float f = 0.039 + 0.961 * pow(edge, 5.0);
  c += room(reflect(-v, n), 0.35) * f * vec3(1.0, 0.72, 0.42) * 0.45;
  vec3 k = normalize(vec3(-0.30, 0.62, 0.72));
  c += vec3(1.0, 0.95, 0.86) * 1.2 * smoothstep(0.9, 1.5, vS) * pow(max(dot(n, normalize(v + k)), 0.0), 150.0);
  // The window runs down the wet side of it in one long, uneven line.
  float w1 = 0.07 + 0.05 * vn(vec2(vA.y * 1.7, 3.0)), u1 = (vA.x + 0.46 + 0.10 * (vn(vec2(vA.y * 1.3, 8.0)) - 0.5)) / w1;
  float u2 = (vA.x - 0.62) / 0.05;
  float line = exp(-u1 * u1) * (0.10 + 0.95 * smoothstep(0.35, 0.75, vn(vec2(vA.y * 1.9, vW.x * 1.5)))) + 0.08 * exp(-u2 * u2);
  c += vec3(1.0, 0.90, 0.74) * 0.42 * line * smoothstep(0.0, 0.3, dot(n, v)) * smoothstep(-0.35, 0.05, n.y + 0.2);
  c += SUNC * s * pow(max(dot(n, normalize(v + uSun)), 0.0), 300.0) * 0.6;
  // Where it reaches the puddle the two are one liquid.
  vec2 pu = domUV(vW.xz);
  float pool = textureLod(tLook, pu, 0.0).r;
  float into = vW.y < 1.9 && pool > 0.05 ? smoothstep(-0.02, 0.32, vW.y - textureLod(tBake, pu, 0.0).r - pool) : 1.0;
  gl_FragColor = vec4(c, into * smoothstep(0.0, 0.30, c0) * smoothstep(0.25, 0.95, vS));
}
`

export const runs = { value: RUNS.map((r) => new THREE.Vector3(...r)) }

export function buildDrips(U: Record<string, THREE.IUniform>) {
  /** What each run brings down to the plate: x, z, cubic centimetres a second. */
  const foot = RUNS.map((r) => new THREE.Vector3(r[0], 6.75, 0))
  const grow = RUNS.map((r) => new THREE.Vector2(r[2], 0))
  const SIDES = 18
  const pos: number[] = []
  const idx: number[] = []
  for (let k = 0; k < RUN_N; k++)
    for (let j = 0; j < RUN_S; j++)
      for (let i = 0; i <= SIDES; i++) {
        const a = pos.length / 3
        pos.push(j, (i / SIDES) * 2 * Math.PI, k)
        if (j < RUN_S - 1 && i < SIDES) idx.push(a, a + 1, a + SIDES + 1, a + 1, a + SIDES + 2, a + SIDES + 1)
      }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  geo.setIndex(idx)
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...U, uRuns: runs, uGrow: { value: grow } }, transparent: true, side: THREE.DoubleSide })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = -1
  /** Honey landing near the front edge at x feeds the runs beside it: they swell, then creep down. */
  function feed(dt: number, x: number, z: number, rate: number, warmth: number) {
    const front = THREE.MathUtils.smoothstep(z, 0.8, 3.6)
    grow.forEach((g, k) => {
      const d = (x - RUNS[k][0]) / 1.5
      const want = Math.min(1.1, front * rate * 0.55 * Math.exp(-d * d))
      g.y += (want - g.y) * (1 - Math.exp(-dt * (want > g.y ? 1.6 : 0.22)))
      // Left alone each still creeps, slower the longer it hangs.
      const idle = g.x > RUNS[k][2] - 0.7 ? 0.018 : 0
      g.x = Math.max(FOOT, g.x - dt * (idle + 2.4 * g.y * g.y) * Math.sqrt(warmth))
      foot[k].z = g.x < FOOT + 0.15 ? 0.03 + 0.9 * g.y : 0
    })
  }
  return { mesh, foot, feed, dispose: () => (geo.dispose(), mat.dispose()) }
}
