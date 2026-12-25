/**
 * GLSL shared by the room's materials, the dust and the light shafts: where
 * the window is, where every slat of the blind sits, and how much sun gets
 * past them to a point in the room. Surfaces, the beams in the air and the
 * motes in them all ask this one function, so a stripe on the floor, the shaft
 * above it and the dust glinting in it always agree.
 */

/** Window opening in the back wall (metres). The wall's room face is z = 0. */
export const WIN = { x0: -0.95, x1: 0.55, y0: 0.98, y1: 2.32 } as const
/** Wall thickness: the opening's outer face is at z = -WALL. */
export const WALL = 0.22
/** The blind hangs in the reveal, just inside the room face. */
export const BLIND_Z = -0.065
/** Slat count, pitch and half-width (the slat is 2 * SLAT_W deep). */
export const SLATS = 17
export const SLAT_PITCH = 0.0765
export const SLAT_W = 0.0445
export const SLAT_TOP = WIN.y1 - 0.075
/** The glazing bar down the middle of the window, in the outer frame plane. */
export const MULLION = { x: (WIN.x0 + WIN.x1) / 2, half: 0.026, z: -0.14 } as const

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n))

export const BLIND_GLSL = /* glsl */ `
uniform float uSlat[${SLATS}];
uniform vec3 uSun;
uniform float uSoft;

float sb_foot = 0.0; // how much of the blind one pixel covers, where the caller knows: stripes finer than that melt together
float sb_cr(vec2 a, vec2 b) { return a.x * b.y - a.y * b.x; }

float sb_box(vec2 q, vec2 lo, vec2 hi, float pen) {
  vec2 a = smoothstep(lo - pen, lo + pen, q) * (1.0 - smoothstep(hi - pen, hi + pen, q));
  return a.x * a.y;
}

/* How much of the sun reaches p: the window opening at both faces of the
   wall, the glazing bar, and the slats the ray to the sun passes. Edges are
   softened by the sun's own width times the distance to what casts them. */
float blindVis(vec3 p) {
  vec3 D = -uSun;
  if (D.z > -0.02) return 0.0;
  if (p.z < -${f(WALL)}) return 1.0;
  vec2 lo = vec2(${f(WIN.x0)}, ${f(WIN.y0)});
  vec2 hi = vec2(${f(WIN.x1)}, ${f(WIN.y1)});

  float tIn = max(-p.z / D.z, 0.0);
  float tOut = max((-${f(WALL)} - p.z) / D.z, 0.0);
  vec3 qi = p + D * tIn;
  vec3 qo = p + D * tOut;
  float vis = sb_box(qi.xy, lo, hi, (0.002 + 0.0047 * tIn) * uSoft) * sb_box(qo.xy, lo, hi, (0.002 + 0.0047 * tOut) * uSoft);

  float tm = max((${f(MULLION.z)} - p.z) / D.z, 0.0);
  vec3 qm = p + D * tm;
  float pm = (0.002 + 0.0047 * tm) * uSoft;
  vis *= smoothstep(${f(MULLION.half)} - pm, ${f(MULLION.half)} + pm, abs(qm.x - ${f(MULLION.x)}));

  float tb = (${f(BLIND_Z)} - p.z) / D.z;
  if (tb > 0.0 && vis > 0.0) {
    vec3 qb = p + D * tb;
    float pen = (0.0015 + 0.0036 * tb) * uSoft + 1.35 * sb_foot;
    vec2 P2 = vec2(p.z, p.y);
    vec2 D2 = normalize(vec2(D.z, D.y));
    float k = floor((${f(SLAT_TOP)} - qb.y) / ${f(SLAT_PITCH)} + 0.5);
    float covered = 0.0;
    for (int j = -2; j <= 2; j++) {
      int i = int(k) + j;
      if (i < 0 || i >= ${SLATS}) continue;
      float yi = ${f(SLAT_TOP)} - float(i) * ${f(SLAT_PITCH)};
      float th = uSlat[i];
      vec2 A = vec2(cos(th), sin(th));
      vec2 E = vec2(${f(BLIND_Z)}, yi) - P2;
      float dA = sb_cr(D2, A);
      float u = sb_cr(E, D2) / (abs(dA) < 1e-4 ? 1e-4 : dA);
      // The slat's shadow box-filtered by the penumbra: how much of a
      // penumbra-wide window around the ray the slat covers.
      float pu = max(pen / max(abs(dA), 0.015), 1e-4);
      float lo = max(abs(u) - pu, -${f(SLAT_W)});
      float hi = min(abs(u) + pu, ${f(SLAT_W)});
      covered += max(hi - lo, 0.0) / (2.0 * pu);
    }
    float open = clamp(1.0 - covered, 0.0, 1.0);
    // The slats end a little inside the reveal on either side.
    float inX = smoothstep(${f(WIN.x0 + 0.012)} - pen, ${f(WIN.x0 + 0.012)} + pen, qb.x) * (1.0 - smoothstep(${f(WIN.x1 - 0.012)} - pen, ${f(WIN.x1 - 0.012)} + pen, qb.x));
    vis *= mix(1.0, open, inX);
  }
  return vis;
}
`

/** The same slat test on the CPU, for how open the blind is overall. */
export function slatOpenness(slat: ArrayLike<number>, sun: readonly [number, number, number]): number {
  const dz = -sun[2]
  const dy = -sun[1]
  const len = Math.hypot(dz, dy) || 1
  const D2 = [dz / len, dy / len]
  let sum = 0
  const n = 48
  for (let s = 0; s < n; s++) {
    // Rays at the slat plane spread over the middle of the window.
    const y = WIN.y0 + 0.1 + ((s + 0.5) / n) * (WIN.y1 - WIN.y0 - 0.2)
    const k = Math.floor((SLAT_TOP - y) / SLAT_PITCH + 0.5)
    let open = 1
    for (let j = -2; j <= 2; j++) {
      const i = k + j
      if (i < 0 || i >= SLATS) continue
      const yi = SLAT_TOP - i * SLAT_PITCH
      const A = [Math.cos(slat[i]), Math.sin(slat[i])]
      const E = [0, yi - y]
      const dA = D2[0] * A[1] - D2[1] * A[0]
      const u = (E[0] * D2[1] - E[1] * D2[0]) / (Math.abs(dA) < 1e-4 ? 1e-4 : dA)
      if (Math.abs(u) < SLAT_W) open = 0
    }
    sum += open
  }
  return sum / n
}

/** Hash and value noise for the texture bakes, periodic so tiles repeat seamlessly. */
export const NOISE_GLSL = /* glsl */ `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float vnoiseP(vec2 p, vec2 per) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 i0 = mod(i, per); vec2 i1 = mod(i + 1.0, per);
  float a = h21(i0); float b = h21(vec2(i1.x, i0.y));
  float c = h21(vec2(i0.x, i1.y)); float d = h21(i1);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbmP(vec2 p, vec2 per) {
  float s = 0.0; float a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * vnoiseP(p, per); p *= 2.0; per *= 2.0; a *= 0.5; }
  return s;
}
`
