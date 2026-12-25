import { NOISE_GLSL } from "./noise"
import { RUN_N } from "./drips"
import { DOMAIN, SHAPE_GLSL, TOP } from "./shape"

/**
 * The honey itself: a thick film on a height field. Between every two
 * neighbouring cells it flows downhill at a rate that grows with the cube of
 * its depth, as thick liquids do, so a thin smear almost stands still while a
 * full pocket levels itself and spills over the ridge into the next.
 */
export const FLOW_FRAG = /* glsl */ `
#define RUNS ${RUN_N}
uniform sampler2D tHoney; uniform sampler2D tBase; uniform float uN; uniform float uDt; uniform float uRun;
uniform vec4 uPourA; uniform vec4 uPourB; // where the thread lands before and after this step, xz at the top and at the plate
uniform vec3 uFoot[RUNS]; uniform float uRad; uniform float uRate; uniform int uStride; uniform bool uDiag;
${NOISE_GLSL}
${SHAPE_GLSL}
int N;
vec2 at(ivec2 c) { return texelFetch(tHoney, clamp(c, ivec2(0), ivec2(N) - 1), 0).rg; }
float hAt(ivec2 c) { return at(c).r; }
float bAt(ivec2 c) { return texelFetch(tBase, clamp(c, ivec2(0), ivec2(N) - 1), 0).r; }
// Honey moving from this cell to a neighbour, negative when it comes the other way.
// Cells talk to near and to farther neighbours in turn, so a deep pool levels as fast as it should.
float topAt(ivec2 c) { return hAt(c) + bAt(c); }
float flux(vec2 me, float b, ivec2 c, ivec2 dir, float dx) {
  ivec2 o = c + dir * uStride;
  vec2 it = at(o);
  float h = me.r, h2 = it.r, b2 = bAt(o), H = h + b, H2 = h2 + b2, D = H - H2;
  float top = max(H, H2), run = dx * float(uStride) * (uDiag ? 1.4142 : 1.0);
  // Only what stands above the highest ground between the two can cross it.
  float sill = max(b, b2);
  for (int i = 1; i < uStride; i++) sill = max(sill, bAt(c + dir * i));
  float up = min(D > 0.0 ? h : h2, top - sill);
  if (up <= 0.0) return 0.0;
  // Only pools that already touch talk at a distance, so the front itself creeps cell by cell and stays round.
  float touch = uStride > 1 ? smoothstep(0.02, 0.09, min(h, h2)) : 1.0;
  if (touch <= 0.0) return 0.0;
  // On a wall the film is as thick as it is across the wall, not down it: g holds how level the honey's surface is.
  float s = abs(D) / run;
  float level = min(max(me.g, texelFetch(tBase, clamp(c, ivec2(0), ivec2(N) - 1), 0).b), max(it.g, texelFetch(tBase, clamp(o, ivec2(0), ivec2(N) - 1), 0).b));
  // Above the ridges there is no wall to cling to, only a heap, and a heap slumps.
  float film = up * mix(level, 3.0, smoothstep(${(TOP - 0.05).toFixed(2)}, ${(TOP + 0.2).toFixed(2)}, top));
  vec2 p = ((vec2(c) + vec2(o)) * 0.5 / uN) * ${DOMAIN.toFixed(1)};
  float slip = 0.55 + 0.9 * vn(p * 1.7 + 3.0); // crust is rough: that is what breaks a sheet into drips
  float q = uRun * slip * uDt / run * max(film - 0.012, 0.0) * film * film * s / sqrt(1.0 + s * s);
  return sign(D) * min(q, min(up * 0.2, abs(D) * 0.2)) * touch;
}
float seg(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / max(dot(d, d), 1e-8), 0.0, 1.0)); }
void main() {
  N = int(uN);
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 p = (gl_FragCoord.xy / uN - 0.5) * ${DOMAIN.toFixed(1)};
  float dx = ${DOMAIN.toFixed(1)} / uN;
  vec2 me = at(c);
  float h = me.r, b = bAt(c), H = h + b;
  ivec2 e = uDiag ? ivec2(1, 1) : ivec2(1, 0), f = uDiag ? ivec2(1, -1) : ivec2(0, 1);
  float out4 = flux(me, b, c, e, dx) + flux(me, b, c, -e, dx) + flux(me, b, c, f, dx) + flux(me, b, c, -f, dx);
  float k = clamp((H - 1.0) / 4.8, 0.0, 1.0);
  float d = seg(p, mix(uPourA.zw, uPourA.xy, k), mix(uPourB.zw, uPourB.xy, k)) / uRad;
  h += uRate * uDt * exp(-d * d) / (3.1416 * uRad * uRad) - out4;
  for (int i = 0; i < RUNS; i++) { vec2 q = (p - uFoot[i].xy) / 0.34; h += uFoot[i].z * uDt * exp(-dot(q, q)) / 0.363; }
  // The waffle drinks it, slowly; the plate only keeps so much.
  h -= uDt * (0.0032 / max(texelFetch(tBase, c, 0).b, 0.1) + (0.012 + 0.16 * max(h - 0.35, 0.0)) * h * (1.0 - k));
  // What goes over the side goes down in the runs (drips.ts), never as a sheet on the crust.
  float o = max(-outline(upperP(p), 11.0), -outline(lowerP(p), 3.0));
  h *= exp(-uDt * 40.0 * smoothstep(0.42, 0.22, o) * smoothstep(-0.12, 0.0, o) * step(1.25, b));
  vec2 g = vec2(topAt(c + ivec2(1, 0)) - topAt(c - ivec2(1, 0)), topAt(c + ivec2(0, 1)) - topAt(c - ivec2(0, 1))) / (2.0 * dx);
  gl_FragColor = vec4(max(h, 0.0), 1.0 / sqrt(1.0 + dot(g, g)), 0.0, 1.0);
}
`

/** Honey ready to look up: depth, slope of its surface, and the sun reaching that surface. */
export const LOOK_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tHoney; uniform sampler2D tBase; uniform float uN; uniform vec3 uSun;
int N;
ivec2 cl(ivec2 c) { return clamp(c, ivec2(0), ivec2(N) - 1); }
float S(ivec2 c) { c = cl(c); return texelFetch(tHoney, c, 0).r + texelFetch(tBase, c, 0).r; }
void main() {
  N = int(uN);
  ivec2 c = ivec2(gl_FragCoord.xy);
  float dx = ${DOMAIN.toFixed(1)} / uN;
  float h = 0.25 * texelFetch(tHoney, c, 0).r + 0.125 * (texelFetch(tHoney, cl(c + ivec2(1, 0)), 0).r + texelFetch(tHoney, cl(c - ivec2(1, 0)), 0).r + texelFetch(tHoney, cl(c + ivec2(0, 1)), 0).r + texelFetch(tHoney, cl(c - ivec2(0, 1)), 0).r)
    + 0.0625 * (texelFetch(tHoney, cl(c + ivec2(1, 1)), 0).r + texelFetch(tHoney, cl(c - ivec2(1, 1)), 0).r + texelFetch(tHoney, cl(c + ivec2(1, -1)), 0).r + texelFetch(tHoney, cl(c - ivec2(1, -1)), 0).r);
  vec2 g = vec2(0.0);
  for (int j = -1; j <= 1; j++) {
    float w = j == 0 ? 0.5 : 0.25;
    g.x += w * (S(c + ivec2(1, j)) - S(c + ivec2(-1, j)));
    g.y += w * (S(c + ivec2(j, 1)) - S(c + ivec2(j, -1)));
  }
  g /= 2.0 * dx;
  // March to the sun over whatever stands in the way.
  float y = texelFetch(tHoney, c, 0).r + texelFetch(tBase, c, 0).g + 0.02, lit = 1.0;
  vec2 dir = uSun.xz / uSun.y;
  float j = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584))));
  for (int i = 0; i < 26; i++) {
    float up = 0.03 + (float(i) + j * 0.6) * (0.05 + float(i) * 0.0075);
    if (y + up > 8.2) break;
    vec2 q = vUv + dir * up / ${DOMAIN.toFixed(1)};
    if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) break;
    float over = S(ivec2(q * uN)) - (y + up);
    lit = min(lit, 0.5 - over / (0.05 + up * 0.07));
  }
  gl_FragColor = vec4(h, g, clamp(lit, 0.0, 1.0));
}
`
