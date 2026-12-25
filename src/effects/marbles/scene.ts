import * as THREE from "three"
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { softShadow } from "../three/shadow"
import { smoothOut } from "../three/smooth"
import { createCradleSound } from "../cradle/sound"
import { CAUSTIC_HEIGHTS, traceCaustics } from "./caustics"

/**
 * Cat's Eye. A wooden tray of glass marbles on an oak table in a patch of
 * afternoon sun from a window. The tray leans toward your hand, so the
 * marbles pour after it, roll and click together; a tap raps the tray and
 * makes them hop. Left alone, the tray leans slowly round and the marbles
 * run round its walls.
 *
 * Units are centimetres. The marbles roll in the tray's own plane (a rolling
 * ball feels 5/7 of the slope's pull), knock each other with impulses, and
 * turn by their rolling so the cat's eye vanes tumble. Clear glass is
 * three.js transmission over coloured vanes inside. The light each glass
 * marble focuses on the tray is ray traced once at load (caustics.ts): a hot
 * core with colour at its edge, petals cut by the turning vanes, dimmed where
 * a window bar's shadow crosses the marble. The window is a frame of bars between the sun
 * and the table that only the shadow map sees, so its mullions fall across
 * the tray, and the same window lights the room the glass reflects.
 */

const NOISE_GLSL = /* glsl */ `
float th(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(th(i), th(i + vec2(1, 0)), f.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), f.x), f.y);
}
`

/**
 * Oiled wood in boards: q.x runs across the grain, q.y along it. Most boards are
 * near the quarter, with fine drifting year rings; a few are flat-sawn and open
 * into narrow arches. Rings, fibre and pores each fade out below a pixel.
 */
const WOOD_GLSL = /* glsl */ `
// The widest a pixel may be on the wood: at a mitre the coordinates jump, and their slope with them.
float woodPx = 1e6;
vec4 wood(vec2 q, float plankW, float plankL, float rings, vec3 a, vec3 b) {
  float pi = floor(q.x / plankW);
  float off = th(vec2(pi, 7.0)) * plankL;
  float pj = floor((q.y + off) / plankL);
  vec2 g = vec2(q.x - pi * plankW, q.y + off - pj * plankL);
  float seed = th(vec2(pi, pj));
  float fx = min(fwidth(q.x) + fwidth(q.y) * 0.05, woodPx);
  float drift = tn(vec2(g.x * 0.06 + seed * 40.0, g.y * 0.02)) - 0.5;
  float wob = tn(vec2(g.x * 0.22 + seed * 17.0, g.y * 0.06)) - 0.5;
  float bx = g.x / plankW - 0.5;
  float plain = g.x * rings + drift * 6.0 + wob * 1.1;
  float arch = g.y * rings * 0.06 * (seed > 0.5 ? 1.0 : -1.0) + bx * bx * plankW * rings * 2.4 + drift * 5.0 + wob * 1.5;
  float w = mix(plain, arch, smoothstep(0.62, 0.70, th(vec2(pi, pj + 5.0)))) + seed * 9.0;
  float fw = fwidth(w);
  float ring = mix(smoothstep(0.05, 0.90, fract(w)) * smoothstep(1.0, 0.92, fract(w)), 0.45, smoothstep(0.2, 0.7, fw));
  ring *= 0.55 + 0.6 * th(vec2(floor(w), pi));
  float fibre = (tn(vec2(g.x * 14.0, g.y * 0.35 + seed * 31.0)) * 0.6 + tn(vec2(g.x * 5.0, g.y * 0.15 + seed * 11.0)) * 0.4 - 0.5) * (1.0 - smoothstep(0.05, 0.13, fx));
  float pore = smoothstep(0.72, 0.93, tn(vec2(g.x * 11.0, g.y * 0.8 + seed * 7.0))) * (1.0 - smoothstep(0.03, 0.10, fx)) * (0.3 + ring);
  float curl = tn(vec2(g.x * 0.20, g.y * 0.30 + wob * 3.0));
  vec3 c = mix(a, b, ring * 0.7);
  c *= (0.90 + 0.20 * curl) * (0.86 + 0.28 * seed) * (1.0 + 0.45 * fibre) * (1.0 - pore * 0.35);
  float ex = min(g.x, plankW - g.x);
  float ey = min(g.y, plankL - g.y);
  float seam = 1.0 - smoothstep(0.0, 0.04 + fx, ex) * smoothstep(0.0, 0.04 + fx, ey);
  c *= 1.0 - seam * 0.6;
  return vec4(c, 0.40 + ring * 0.10 + pore * 0.18 + seam * 0.3 - curl * 0.06);
}
`

const VERT_FS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`
const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(min(c * max(l - uThreshold, 0.0) / max(l, 1e-4), vec3(60.0)), 1.0);
}
`
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.227027;
  c += texture2D(tSrc, vUv + uDir * 1.3846).rgb * 0.316216;
  c += texture2D(tSrc, vUv - uDir * 1.3846).rgb * 0.316216;
  c += texture2D(tSrc, vUv + uDir * 3.2308).rgb * 0.070270;
  c += texture2D(tSrc, vUv - uDir * 3.2308).rgb * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}
`
const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom;
uniform vec2 uRes; uniform float uTime; uniform float uFade; uniform vec3 uFadeCol;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * 0.12;
  c = aces(c * 0.9);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.72, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.5));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

/**
 * The sun focused by a glass marble, from the traced maps in caustics.ts.
 * Drawn flat on the tray floor, it multiplies the wood it lands on, so the
 * grain shows through the light as it would. A cat's eye's vanes sit in the
 * light's path: each texel knows roughly where its rays crossed the glass,
 * so the vanes, turned with the marble, cut dark petals into the spot that
 * wheel round as it rolls.
 */
const CAUSTIC_VERT = /* glsl */ `
attribute vec3 aCol;
attribute vec4 aInfo;
attribute vec4 aQ;
attribute vec3 aVane;
varying vec2 vP;
varying vec3 vVane;
varying vec3 vCol;
varying vec2 vSE;
varying vec4 vQ;
void main() {
  vP = position.xz * aInfo.yz;
  vCol = aCol;
  vSE = vec2(aInfo.x, aInfo.w);
  vQ = aQ;
  vVane = aVane;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`
const CAUSTIC_FRAG = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray tLight;
uniform sampler2DArray tPath;
uniform vec2 uExt[${CAUSTIC_HEIGHTS.length}];
uniform vec3 uDir;
uniform float uGain;
varying vec2 vP;
varying vec3 vCol;
varying vec2 vSE;
varying vec4 vQ;
varying vec3 vVane;
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void slice(int s, out vec3 l, out vec4 p) {
  vec2 uv = vP / uExt[s] * 0.5 + 0.5;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) { l = vec3(0.0); p = vec4(0.0); return; }
  vec2 far = abs(uv * 2.0 - 1.0);
  l = texture(tLight, vec3(uv, float(s))).rgb * (1.0 - smoothstep(0.6, 0.98, max(far.x, far.y)));
  p = texture(tPath, vec3(uv, float(s)));
}
// Inside a petal's span, and which side of the nearest petal: the vanes are
// four twisted ribbons through the axis (vaneGeometry).
vec2 petal(vec3 q) {
  float y = q.y;
  if (abs(y) > 0.84) return vec2(0.0, 1.0);
  float s = y / 1.68 + 0.5;
  float rm = 0.7 * sqrt(max(1.0 - (y / 0.86) * (y / 0.86), 0.0)) * (0.75 + 0.25 * sin(s * 3.14159));
  float rho = length(q.xz);
  float t = rho / max(rm, 1e-3);
  return vec2(step(t, 1.0), sin(2.0 * (atan(q.z, q.x) - y * 1.6 - t * t * 0.35)));
}
void main() {
  int s0 = int(floor(vSE.x));
  int s1 = min(s0 + 1, ${CAUSTIC_HEIGHTS.length - 1});
  float f = fract(vSE.x);
  vec3 l0, l1; vec4 p0, p1;
  slice(s0, l0, p0);
  slice(s1, l1, p1);
  vec3 e = mix(l0, l1, f);
  if (max(e.r, max(e.g, e.b)) < 1e-3) discard;
  vec3 vis = vec3(1.0);
  if (vSE.y > 0.5) {
    vec4 p = mix(p0, p1, f);
    vec3 m = qrot(vQ, p.xyz);
    vec3 d = qrot(vQ, uDir);
    float b = dot(m, d);
    float hl = sqrt(max(1.0 - dot(m, m) + b * b, 0.0));
    vec3 a = m - d * b;
    float hit = 0.0;
    vec2 prev = petal(a - d * hl);
    for (int k = 1; k <= 12; k++) {
      vec2 cur = petal(a + d * hl * (float(k) / 6.0 - 1.0));
      if (cur.x * prev.x > 0.5 && cur.y * prev.y <= 0.0) hit = 1.0;
      prev = cur;
    }
    // A ray through a vane comes out faint and in its colour. Where the rays
    // come from all over the glass (near focus) the vanes only dim the light.
    vec3 through = mix(vec3(1.0), vVane * 0.6 + 0.2, hit * 0.45);
    vis = mix(mix(vec3(0.62), vVane, 0.12), through, p.w);
  }
  gl_FragColor = vec4(e * vCol * vis * uGain, 1.0);
}
`
/** A contact pool: the dark where marble meets wood, multiplied in. */
const POOL_VERT = /* glsl */ `
attribute vec3 aCol;
varying vec2 vUv;
varying vec3 vCol;
void main() {
  vUv = uv * 2.0 - 1.0;
  vCol = aCol;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`
const POOL_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vCol;
void main() {
  float r2 = dot(vUv, vUv);
  gl_FragColor = vec4(vec3(1.0 - vCol.x * exp(-r2 * 3.4) * smoothstep(1.0, 0.5, r2)), 1.0);
}
`

type Kind = "eye" | "tint" | "swirl" | "steel"
interface Marble {
  kind: Kind
  slot: number
  r: number
  m: number
  x: number
  z: number
  vx: number
  vz: number
  y: number
  vy: number
  q: THREE.Quaternion
  tint: THREE.Color
  vane?: THREE.Color
}

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Inside a glass ball of radius one: the vane of a cat's eye, four petals twisted round the axis. */
const BALL_GLSL = /* glsl */ `
varying vec3 vBall; flat varying vec3 vEye; flat varying vec3 vSunB; flat varying vec3 vCen; flat varying mat3 vRot; flat varying vec4 vVane; flat varying float vLit;
// Distance to the nearest petal; how far out along it, and which one.
float vaneAt(vec3 q, out float t, out float ang) {
  float y = clamp(q.y, -0.84, 0.84);
  float rm = 0.48 * sqrt(max(1.0 - (y / 0.86) * (y / 0.86), 0.0)) * (0.72 + 0.28 * cos(y * 1.87));
  float rho = length(q.xz);
  t = rho / max(rm, 0.02);
  ang = atan(q.z, q.x) - q.y * 1.6 - t * t * 0.35;
  float across = rho * abs(sin(2.0 * ang)) * 0.5 - 0.05 * (1.12 - min(t, 1.0));
  return max(max(across, rho - rm), abs(q.y) - 0.84);
}
`
const BALL_FRAG = /* glsl */ `
{
  vec3 nB = normalize(vBall);
  vec3 rd = normalize(vBall - vEye);
  vec3 d1 = refract(rd, nB, 0.66);
  float chord = max(-2.0 * dot(nB, d1), 0.0);
  vec3 ex = nB + d1 * chord;
  vec3 tint = diffuseColor.rgb;

  // The petals, met by walking along the ray.
  float seen = 0.0; vec3 petals = vec3(0.0); float upTo = chord;
  if (vVane.w > 0.5) {
    float s = 0.02, near = 1.0, sN = 0.02, t, ang;
    for (int i = 0; i < 40; i++) {
      float d = vaneAt(nB + d1 * s, t, ang);
      if (d < near) { near = d; sN = s; }
      if (d < 0.004) break;
      s += max(d * 0.6, 0.006);
      if (s > chord) break;
    }
    // A ray that only just misses a petal takes its colour at the nearest point, or edges fray.
    float soft = 0.012 + 1.2 * fwidth(vBall.x) + 1.2 * fwidth(vBall.y);
    seen = 1.0 - smoothstep(0.004, 0.004 + soft, near);
    upTo = sN;
    if (seen > 0.0) {
      vec3 q = nB + d1 * min(sN, chord);
      float t1, a1; vec2 e = vec2(0.03, 0.0);
      float d0 = vaneAt(q, t, ang);
      vec3 g = normalize(vec3(vaneAt(q + e.xyy, t1, a1), vaneAt(q + e.yxy, t1, a1), vaneAt(q + e.yyx, t1, a1)) - d0 + 1e-5);
      // One colour, or that and white by turns, or that and its lighter self.
      float turn_ = smoothstep(-0.09, 0.09, sin(ang + 0.785) * sin(ang - 0.785));
      vec3 other = vVane.w < 1.5 ? vVane.rgb : vVane.w < 2.5 ? vec3(0.86, 0.84, 0.78) : mix(vVane.rgb, vec3(0.95, 0.78, 0.30), 0.6);
      vec3 base = mix(vVane.rgb, other, turn_);
      base *= 0.90 + 0.05 * sin(q.y * 17.0 + t * 7.0 + ang);
      float face = abs(dot(g, vSunB));
      petals = base * (uSunCol * vLit * (0.62 + 0.8 * face) + vec3(0.16, 0.15, 0.15));
    }
  }

  // Out at the back.
  float rB = length(vRot[0]);
  vec3 d2 = refract(d1, -ex, 1.5);
  vec3 wE = vCen + vRot * ex;
  vec3 wD = normalize(vRot * (dot(d2, d2) > 0.0 ? d2 : d1));
  vec3 room = mix(vec3(0.07, 0.05, 0.035), vec3(0.24, 0.225, 0.21), smoothstep(-0.2, 0.9, wD.y));
  vec3 bg = room;
  if (wD.y < 0.0) {
    float tF = min((vCen.y - rB - wE.y) / min(wD.y, -0.02), 9.0);
    vec3 h = wE + wD * max(tF, 0.0);
    vec4 c = projectionMatrix * viewMatrix * vec4(h, 1.0);
    vec3 wood = getTransmissionSample(c.xy / c.w * 0.5 + 0.5, 0.12, 1.5).rgb;
    // The ball lights the wood it stands on: the sun it gathers lands on the far side of its foot.
    vec2 spot = h.xz - (vCen.xz - uSunDir.xz * (rB / max(uSunDir.y, 0.2)) * 0.9);
    wood = wood * 1.25 + uSunCol * vLit * vec3(0.62, 0.44, 0.26) * (0.35 * exp(-dot(spot, spot) / (rB * rB * 1.6)) + 1.6 * exp(-dot(spot, spot) / (rB * rB * 0.12)));
    bg = mix(room, wood, smoothstep(0.0, 0.18, -wD.y));
  }
  vec3 deep = pow(max(tint, vec3(0.02)), vec3(1.75 * chord));
  vec3 thru = bg * deep;
  // Sun gathered inside, glowing on the side away from the window.
  float gather = pow(max(dot(ex, -vSunB), 0.0), 7.0);
  thru += uSunCol * vLit * pow(max(tint, vec3(0.02)), vec3(1.0)) * (1.15 * gather + 0.16 * pow(max(dot(ex, -vSunB), 0.0), 2.0)) * (vVane.w > 0.5 ? 0.35 : 1.0);
  // A few seeds of air and a faint stir in the melt.
  if (vVane.w < 0.5) {
    vec3 mid = nB + d1 * chord * 0.5;
    thru *= 0.86 + 0.28 * sin(mid.x * 5.0 + 3.0 * sin(mid.y * 4.0 + vCen.x) + vCen.z) * sin(mid.z * 4.0 + vCen.x);
    for (int i = 0; i < 5; i++) {
      vec3 b = 0.62 * sin(vec3(1.7, 2.9, 4.3) * (float(i) + 1.0) + vCen.y * 0.0 + float(i * i));
      float off = length(cross(b - nB, d1)), r = 0.028 + 0.012 * float(i % 3);
      thru *= 1.0 - 0.35 * smoothstep(r, r * 0.8, off) * smoothstep(r * 0.4, r * 0.75, off);
      thru += uSunCol * vLit * tint * 0.7 * smoothstep(r * 0.45, 0.0, off);
    }
  }
  thru = mix(thru, petals * pow(max(tint, vec3(0.02)), vec3(upTo)), seen);
  // Looking along the skin of the ball the glass goes dark.
  thru *= mix(0.35, 1.0, smoothstep(0.0, 0.7, chord));
  totalDiffuse = thru;
}
`

/** Opaque swirl marbles: eight designs, one row each, wrapped round the sphere. */
const SWIRLS: { base: string; bands: string[]; turns: number; amp: number; width: number }[] = [
  { base: "#f1ece2", bands: ["#c8312b", "#1f5fa8"], turns: 2, amp: 0.32, width: 0.09 },
  { base: "#121518", bands: ["#e8b23a", "#e8e2d4"], turns: 3, amp: 0.28, width: 0.06 },
  { base: "#7a1f1c", bands: ["#f0d9a8", "#e7e2d8"], turns: 1, amp: 0.36, width: 0.12 },
  { base: "#e6f1ec", bands: ["#1b8a6b", "#f2a33a", "#1b8a6b"], turns: 2, amp: 0.3, width: 0.07 },
  { base: "#24365e", bands: ["#f2f0ea", "#d9a441"], turns: 3, amp: 0.26, width: 0.05 },
  { base: "#f3e7c8", bands: ["#9b3b8f", "#2a9fbc"], turns: 3, amp: 0.34, width: 0.08 },
  { base: "#d9572b", bands: ["#f8efe0", "#2d2a26"], turns: 2, amp: 0.3, width: 0.07 },
  { base: "#eef3f6", bands: ["#2c7fd0", "#6cc3e8", "#e04b3c"], turns: 3, amp: 0.26, width: 0.05 },
]

function swirlAtlas(): THREE.CanvasTexture {
  const W = 512
  const RH = 128
  const cv = document.createElement("canvas")
  cv.width = W
  cv.height = RH * SWIRLS.length
  const g = cv.getContext("2d")!
  const r = rng(31)
  SWIRLS.forEach((d, row) => {
    const y0 = row * RH
    g.fillStyle = d.base
    g.fillRect(0, y0, W, RH)
    // Cloudy milk in the base glass.
    for (let i = 0; i < 160; i++) {
      g.fillStyle = `rgba(255,255,255,${0.03 + r() * 0.05})`
      g.beginPath()
      g.ellipse(r() * W, y0 + r() * RH, 6 + r() * 30, 2 + r() * 6, 0, 0, Math.PI * 2)
      g.fill()
    }
    d.bands.forEach((col, bi) => {
      const ph = (bi / d.bands.length) * Math.PI * 2 + r() * 0.6
      g.fillStyle = col
      g.beginPath()
      const steps = 128
      const top: [number, number][] = []
      const bot: [number, number][] = []
      for (let s = 0; s <= steps; s++) {
        const u = s / steps
        const c = 0.5 + d.amp * Math.sin(u * Math.PI * 2 * d.turns + ph) + 0.04 * Math.sin(u * 37 + ph * 3)
        const wv = d.width * (0.7 + 0.5 * Math.sin(u * Math.PI * 2 * (d.turns + 1) + ph * 2))
        top.push([u * W, y0 + (c - wv) * RH])
        bot.push([u * W, y0 + (c + wv) * RH])
      }
      g.moveTo(top[0][0], top[0][1])
      for (const p of top) g.lineTo(p[0], p[1])
      for (let s = bot.length - 1; s >= 0; s--) g.lineTo(bot[s][0], bot[s][1])
      g.closePath()
      g.fill()
    })
  })
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = THREE.RepeatWrapping
  t.anisotropy = 4
  return t
}

export default function create(canvas: HTMLCanvasElement): ThreeScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: true })
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0.03, 0.025, 0.02)
  const camera = new THREE.PerspectiveCamera(28, 16 / 9, 10, 900)

  // Toward the sun: low from the back left, through a window.
  const L = new THREE.Vector3(-0.3, 0.58, -0.76).normalize()

  // ---- The room the glass reflects: a dark room, the window with its bars
  // in the sun's direction, a pale ceiling, a warm table below.
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  envScene.background = new THREE.Color(0.035, 0.03, 0.028)
  const envGeo: THREE.BufferGeometry[] = []
  const card = (w: number, h: number, c: [number, number, number], pos: THREE.Vector3, look: THREE.Vector3) => {
    const geo = new THREE.PlaneGeometry(w, h)
    envGeo.push(geo)
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide }))
    m.position.copy(pos)
    m.lookAt(look)
    envScene.add(m)
    return m
  }
  {
    const wc = L.clone().multiplyScalar(9)
    const o = new THREE.Vector3()
    // Four panes with a cross of bars between them.
    const right = new THREE.Vector3().crossVectors(L, new THREE.Vector3(0, 1, 0)).normalize()
    const up = new THREE.Vector3().crossVectors(right, L).normalize()
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const p = wc.clone().addScaledVector(right, a * 1.05).addScaledVector(up, b * 1.35)
      card(1.9, 2.5, [6, 5.6, 4.9], p, o)
    }
    card(14, 14, [0.32, 0.3, 0.28], new THREE.Vector3(0, 9, 0), o)
    card(30, 30, [0.09, 0.06, 0.04], new THREE.Vector3(0, -2, 0), new THREE.Vector3(0, 0, 0))
    card(6, 3, [0.5, 0.58, 0.72], new THREE.Vector3(8, 2.5, 5), o)
  }
  const env = pmrem.fromScene(envScene, 0.015).texture
  pmrem.dispose()
  envScene.traverse((o) => {
    if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose()
  })
  for (const g of envGeo) g.dispose()

  // ---- Sun through the window, and very little else.
  const SUN_COL = new THREE.Color(1.0, 0.86, 0.68)
  const sun = new THREE.DirectionalLight(SUN_COL, 3.8)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  {
    const sc = sun.shadow.camera
    sc.left = -90
    sc.right = 90
    sc.top = 90
    sc.bottom = -90
    sc.near = 20
    sc.far = 400
  }
  sun.shadow.bias = -0.0003
  sun.shadow.normalBias = 0.04
  sun.shadow.radius = 1.05
  sun.position.copy(L).multiplyScalar(220)
  sun.target.position.set(0, 0, 0)
  scene.add(sun, sun.target)
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.5, 0.55, 0.65), new THREE.Color(0.2, 0.13, 0.08), 0.22))

  // The window: bars and a wall round the opening, seen only by the shadow map.
  const gobo = new THREE.Group()
  {
    const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
    const add = (w: number, h: number, x: number, y: number, z = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 1), ghost)
      m.position.set(x, y, z)
      m.castShadow = true
      gobo.add(m)
    }
    const OW = 120
    const OH = 130
    add(400, 200, 0, OH / 2 + 100) // wall above
    add(400, 200, 0, -OH / 2 - 100) // sill and below
    add(200, OH, -OW / 2 - 100, 0) // left
    add(200, OH, OW / 2 + 100, 0) // right
    add(OW, 2.2, 0, 0) // transom
    add(2.2, OH, 0, 0, 1.4) // mullion, set back so it never shares a plane with the transom
    // Glazing bars: small panes, as in an old sash.
    for (const fy of [-0.5, 0.5]) add(OW, 0.8, 0, (OH / 2) * fy)
    for (const fx of [-0.5, 0.5]) add(0.8, OH, (OW / 2) * fx, 0, 1.4)
    gobo.position.copy(L).multiplyScalar(150).add(new THREE.Vector3(-12.5, 0, 4))
    gobo.lookAt(gobo.position.clone().sub(L))
  }
  scene.add(gobo)
  gobo.updateMatrixWorld(true)
  const goboInv = gobo.matrixWorld.clone().invert()
  const gp = new THREE.Vector3()
  /**
   * How much of the sun reaches a ball of radius r at p, past the window:
   * the ball's sunward disc against the bars, softened by the sun's own size.
   * Matches the shadow map's bars so a spot dims where a bar's shadow falls.
   */
  const windowLight = (p: THREE.Vector3, r: number) => {
    const t = gp.copy(gobo.position).sub(p).dot(L)
    gp.copy(p).addScaledVector(L, t).applyMatrix4(goboInv)
    const rr = r * 0.8 + 0.6
    const cover = (d: number, b: number) => THREE.MathUtils.clamp((Math.min(d + b, rr) - Math.max(d - b, -rr)) / (2 * rr), 0, 1)
    const open = (q: number, half: number) => THREE.MathUtils.clamp((half - Math.abs(q)) / (2 * rr) + 0.5, 0, 1)
    const vx = open(gp.x, 60) * (1 - cover(-gp.x, 1.1) - cover(-30 - gp.x, 0.4) - cover(30 - gp.x, 0.4))
    const vy = open(gp.y, 65) * (1 - cover(-gp.y, 1.1) - cover(-32.5 - gp.y, 0.4) - cover(32.5 - gp.y, 0.4))
    return Math.max(vx, 0) * Math.max(vy, 0)
  }

  const trayInv = { value: new THREE.Matrix4() }

  // ---- Table: dark oiled oak boards.
  const tableMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.5, envMap: env, envMapIntensity: 0.25, specularIntensity: 0.35 })
  tableMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vTW = (modelMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vTW;\n${NOISE_GLSL}\n${WOOD_GLSL}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  vec4 wd = wood(vTW.xz * 1.5 + vec2(300.0), 15.0, 260.0, 1.1, vec3(0.135, 0.066, 0.034), vec3(0.062, 0.028, 0.014));
  diffuseColor.rgb *= wd.rgb;`
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = wd.a + 0.12;")
  }
  softShadow(tableMat)
  const table = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), tableMat)
  table.rotation.x = -Math.PI / 2
  table.receiveShadow = true
  scene.add(table)

  // ---- Tray: honey maple, a floor of two boards inside a rounded frame.
  const HW = 13 // inner half width (x)
  const HD = 13 // inner half depth (z)
  const WALL = 1.6
  const RIM = 2.2
  const FLOOR = 1.0
  const tray = new THREE.Group()
  tray.position.y = 0.6 // on small feet
  scene.add(tray)
  const trayMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.45, envMap: env, envMapIntensity: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.22 })
  trayMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTrayInv = trayInv
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform mat4 uTrayInv;\nvarying vec3 vTL;\nvarying vec3 vTN;")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\n  vTL = (uTrayInv * modelMatrix * vec4(transformed, 1.0)).xyz;\n  vTN = normalize(mat3(uTrayInv) * mat3(modelMatrix) * objectNormal);"
      )
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vTL;\nvarying vec3 vTN;\n${NOISE_GLSL}\n${WOOD_GLSL}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  // The frame is mitred: grain runs along each rail and turns at the corners,
  // where a hairline shows on top. The floor's three boards run front to back.
  float onFloor = step(max(abs(vTL.x) - ${HW.toFixed(1)}, abs(vTL.z) - ${HD.toFixed(1)}), 0.02) * step(vTL.y, ${(FLOOR + 0.05).toFixed(2)});
  float sideRail = step(abs(vTL.z), abs(vTL.x));
  float across = sideRail > 0.5 ? abs(vTL.x) - ${HW.toFixed(1)} + vTL.y : abs(vTL.z) - ${HD.toFixed(1)} + vTL.y;
  vec2 rail = vec2(across + 3.0 + (sideRail > 0.5 ? 40.0 : 80.0) + (vTL.x + vTL.z > 0.0 ? 200.0 : 0.0), sideRail > 0.5 ? vTL.z : vTL.x);
  woodPx = length(fwidth(vTL));
  vec4 wd = onFloor > 0.5
    ? wood(vTL.xz + vec2(${(HW + 26 / 3 * 3).toFixed(1)}, 0.0), ${(26 / 3).toFixed(4)}, 400.0, 1.5, vec3(0.66, 0.44, 0.22), vec3(0.50, 0.29, 0.125))
    : wood(rail, 40.0, 400.0, 2.0, vec3(0.50, 0.26, 0.105), vec3(0.33, 0.145, 0.05));
  float mitred = (abs(vTL.x) - abs(vTL.z)) * 0.7071, mitre = abs(mitred);
  wd.rgb *= 1.0 - (1.0 - onFloor) * 0.38 * (1.0 - smoothstep(0.02, 0.05 + fwidth(mitred) * 1.3, mitre));
  vec3 an = abs(vTN);
  // Wear: the floor is a touch paler and duller where marbles have run for years.
  float worn = onFloor * (1.0 - smoothstep(4.0, 12.0, length(vTL.xz)));
  // The corner where floor and rail meet never sees the whole room.
  float nook = onFloor * (1.0 - smoothstep(0.0, 1.6, min(${HW.toFixed(1)} - abs(vTL.x), ${HD.toFixed(1)} - abs(vTL.z))));
  wd.rgb *= 1.0 - 0.35 * nook;
  diffuseColor.rgb *= wd.rgb * (1.0 + worn * 0.08);`
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = wd.a + worn * 0.1;")
  }
  softShadow(trayMat)
  const trayGeos: THREE.BufferGeometry[] = []
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, rad: number) => {
    const g = new RoundedBoxGeometry(w, h, d, 3, rad)
    trayGeos.push(g)
    const m = new THREE.Mesh(g, trayMat)
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    tray.add(m)
  }
  box(HW * 2 + 0.6, FLOOR, HD * 2 + 0.6, 0, FLOOR / 2, 0, 0.05)
  {
    // The frame in one piece, its edges eased, its corners rounded outside.
    const ring = (hw: number, hd: number, r: number, path: THREE.Path) => {
      path.moveTo(-hw + r, -hd)
      path.lineTo(hw - r, -hd)
      path.absarc(hw - r, -hd + r, r, -Math.PI / 2, 0, false)
      path.lineTo(hw, hd - r)
      path.absarc(hw - r, hd - r, r, 0, Math.PI / 2, false)
      path.lineTo(-hw + r, hd)
      path.absarc(-hw + r, hd - r, r, Math.PI / 2, Math.PI, false)
      path.lineTo(-hw, -hd + r)
      path.absarc(-hw + r, -hd + r, r, Math.PI, Math.PI * 1.5, false)
      return path
    }
    const E = 0.32
    const shape = ring(HW + WALL - E, HD + WALL - E, 1.3, new THREE.Shape()) as THREE.Shape
    shape.holes.push(ring(HW + E, HD + E, 0.25, new THREE.Path()))
    const g0 = new THREE.ExtrudeGeometry(shape, { depth: RIM + FLOOR - 2 * E, bevelEnabled: true, bevelThickness: E, bevelSize: E, bevelSegments: 6, curveSegments: 12 })
    g0.rotateX(-Math.PI / 2)
    g0.translate(0, E, 0)
    const g = toCreasedNormals(g0, 0.6)
    g0.dispose()
    trayGeos.push(g)
    const m = new THREE.Mesh(g, trayMat)
    m.castShadow = m.receiveShadow = true
    tray.add(m)
  }
  for (const [fx, fz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(3, 0.8, 3, fx * (HW - 1), -0.4, fz * (HD - 1), 0.3)

  // ---- The marbles.
  const rand = rng(7)
  const marbles: Marble[] = []
  const counts = { eye: 0, tint: 0, swirl: 0, steel: 0 }
  const EYE_TINTS = [
    [0.93, 1.0, 0.96],
    [0.95, 0.98, 1.0],
    [0.9, 1.0, 0.93],
  ]
  const CLEAR_TINTS = [
    [0.35, 0.82, 0.78],
    [1.0, 0.62, 0.22],
    [0.3, 0.45, 1.0],
    [0.35, 0.85, 0.42],
    [0.95, 0.3, 0.42],
  ]
  const VANE_COLS = ["#e03a2f", "#1f63c9", "#f2b51f", "#1a9a5c", "#ec6a1e", "#7a3fb0", "#f0f0ea", "#14a3b8", "#d43a8a"]
  const plan: Kind[] = []
  for (let i = 0; i < 34; i++) plan.push("eye")
  for (let i = 0; i < 13; i++) plan.push("tint")
  for (let i = 0; i < 24; i++) plan.push("swirl")
  for (let i = 0; i < 3; i++) plan.push("steel")
  for (const kind of plan) {
    const big = kind !== "steel" && rand() < 0.07
    const r = big ? 1.25 : kind === "steel" ? 0.8 : 0.78 + rand() * 0.06
    const tint = new THREE.Color()
    if (kind === "eye") tint.setRGB(...(EYE_TINTS[Math.floor(rand() * EYE_TINTS.length)] as [number, number, number]))
    if (kind === "tint") tint.setRGB(...(CLEAR_TINTS[counts.tint % CLEAR_TINTS.length] as [number, number, number]))
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * 6.28, rand() * 6.28, rand() * 6.28))
    let x = 0
    let z = 0
    for (let k = 0; k < 200; k++) {
      x = (rand() * 2 - 1) * (HW - r)
      z = (rand() * 2 - 1) * (HD - r)
      if (marbles.every((o) => Math.hypot(o.x - x, o.z - z) > o.r + r + 0.15)) break
    }
    const m = kind === "steel" ? 7.9 / 2.5 : 1
    marbles.push({ kind, slot: counts[kind]++, r, m: m * r * r * r, x, z, vx: 0, vz: 0, y: 0, vy: 0, q, tint })
  }
  const N = marbles.length

  const sphere = new THREE.SphereGeometry(1, 48, 32)
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0,
    roughness: 0.03,
    transmission: 1,
    thickness: 1.5,
    ior: 1.52,
    envMap: env,
    envMapIntensity: 1.2,
    specularIntensity: 1,
  })
  // A solid glass ball, followed ray by ray: in through the front, past the
  // twisted petals of colour, and out at the back onto the wood or the room.
  glassMat.onBeforeCompile = (sh) => {
    sh.uniforms.uSunDir = { value: L }
    sh.uniforms.uSunCol = { value: SUN_COL }
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec4 aVane; attribute float aLit;
uniform vec3 uSunDir;
varying vec3 vBall; flat varying vec3 vEye; flat varying vec3 vSunB; flat varying vec3 vCen; flat varying mat3 vRot; flat varying vec4 vVane; flat varying float vLit;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
  vBall = position; vRot = mat3(instanceMatrix); vCen = instanceMatrix[3].xyz; vVane = aVane; vLit = aLit;
  mat3 toBall = transpose(vRot) / dot(vRot[0], vRot[0]);
  vEye = toBall * (cameraPosition - vCen); vSunB = normalize(toBall * uSunDir);`
      )
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform vec3 uSunDir; uniform vec3 uSunCol;\n${BALL_GLSL}`)
      .replace("#include <transmission_fragment>", BALL_FRAG)
  }
  const ballGeo = sphere.clone()
  const nBall = counts.eye + counts.tint
  const aVane = new THREE.InstancedBufferAttribute(new Float32Array(nBall * 4), 4)
  const aLit = new THREE.InstancedBufferAttribute(new Float32Array(nBall).fill(1), 1)
  ballGeo.setAttribute("aVane", aVane)
  ballGeo.setAttribute("aLit", aLit)
  const glass = new THREE.InstancedMesh(ballGeo, glassMat, nBall)
  glass.castShadow = true
  glass.frustumCulled = false
  const atlas = swirlAtlas()
  const swirlMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: atlas, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04, envMap: env, envMapIntensity: 1.0 })
  const aRow = new THREE.InstancedBufferAttribute(new Float32Array(counts.swirl), 1)
  swirlMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aRow;")
      .replace("#include <uv_vertex>", `#include <uv_vertex>\n  vMapUv.y = (vMapUv.y + ${(SWIRLS.length - 1).toFixed(1)} - aRow) / ${SWIRLS.length.toFixed(1)};`)
  }
  const swirlGeo = sphere.clone()
  swirlGeo.setAttribute("aRow", aRow)
  softShadow(swirlMat, 4)
  const swirl = new THREE.InstancedMesh(swirlGeo, swirlMat, counts.swirl)
  swirl.castShadow = true
  swirl.receiveShadow = true
  swirl.frustumCulled = false
  const steelMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.56, 0.57, 0.58), metalness: 1, roughness: 0.1, envMap: env, envMapIntensity: 1.3 })
  const steel = new THREE.InstancedMesh(sphere, steelMat, counts.steel)
  steel.castShadow = true
  steel.receiveShadow = true
  steel.frustumCulled = false
  // Shadows drawn from the near side of each ball, or the light creeps in under it where it touches the wood.
  for (const m of [glassMat, swirlMat, steelMat]) m.shadowSide = THREE.FrontSide
  scene.add(glass, swirl, steel)

  {
    const c = new THREE.Color()
    for (const mb of marbles) {
      if (mb.kind === "eye" || mb.kind === "tint") glass.setColorAt(mb.kind === "eye" ? mb.slot : counts.eye + mb.slot, mb.tint)
      if (mb.kind === "eye") {
        c.set(VANE_COLS[Math.floor(rand() * VANE_COLS.length)]).convertSRGBToLinear()
        aVane.setXYZW(mb.slot, c.r, c.g, c.b, 1 + Math.floor(rand() * 3))
        mb.vane = c.clone()
      }
      if (mb.kind === "swirl") aRow.array[mb.slot] = mb.slot % SWIRLS.length
    }
    glass.instanceColor!.needsUpdate = true
    aRow.needsUpdate = true
  }
  // The glass's own tints also colour what it throws on the wood.
  const nGlass = counts.eye + counts.tint

  // ---- Light thrown and contact pools, both flat on the tray floor.
  const quad = new THREE.PlaneGeometry(2, 2)
  quad.rotateX(-Math.PI / 2)
  const aCaus = new THREE.InstancedBufferAttribute(new Float32Array(nGlass * 3), 3)
  const aCausInfo = new THREE.InstancedBufferAttribute(new Float32Array(nGlass * 4), 4)
  const aCausQ = new THREE.InstancedBufferAttribute(new Float32Array(nGlass * 4), 4)
  const causGeo = quad.clone()
  causGeo.setAttribute("aCol", aCaus)
  causGeo.setAttribute("aInfo", aCausInfo)
  causGeo.setAttribute("aQ", aCausQ)
  const aCausVane = new THREE.InstancedBufferAttribute(new Float32Array(nGlass * 3), 3)
  causGeo.setAttribute("aVane", aCausVane)
  for (const mb of marbles) if (mb.vane) aCausVane.setXYZ(mb.slot, mb.vane.r, mb.vane.g, mb.vane.b)
  // Traced for the sun's height over the level tray; the lean changes it by a few degrees at most.
  const sinE = L.y
  const cosE = Math.hypot(L.x, L.z)
  const cmaps = traceCaustics(sinE, cosE)
  const causMat = new THREE.ShaderMaterial({
    vertexShader: CAUSTIC_VERT,
    fragmentShader: CAUSTIC_FRAG,
    uniforms: {
      tLight: { value: cmaps.light },
      tPath: { value: cmaps.path },
      uExt: { value: cmaps.extent },
      uDir: { value: new THREE.Vector3(0, -sinE, -cosE) },
      uGain: { value: 9 },
    },
    transparent: true,
    depthWrite: false,
    // dst * (1 + light): the focused sun lights the wood it falls on.
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.OneFactor,
  })
  const caustics = new THREE.InstancedMesh(causGeo, causMat, nGlass)
  caustics.frustumCulled = false
  caustics.renderOrder = 2
  const aPool = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3)
  const poolGeo = quad.clone()
  poolGeo.setAttribute("aCol", aPool)
  const poolMat = new THREE.ShaderMaterial({
    vertexShader: POOL_VERT,
    fragmentShader: POOL_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
  })
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, N)
  pools.frustumCulled = false
  pools.renderOrder = 1
  tray.add(caustics, pools)

  // ---- Post.
  const out = smoothOut(renderer)
  const hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true })
  const bloomA = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const bloomB = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const fsQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  fsQuad.frustumCulled = false
  const fsScene = new THREE.Scene()
  fsScene.add(fsQuad)
  const pass = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
    fsQuad.material = mat
    renderer.setRenderTarget(rt)
    renderer.render(fsScene, fsCam)
  }
  const fsMat = (frag: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({ vertexShader: VERT_FS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false })
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 2.2 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: hdr.texture },
    tBloom: { value: bloomA.texture },
    uRes: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(0.2, 0.13, 0.08) },
  })

  // ---- Sound: glass knocks, made fresh for each hit.
  const sound = createCradleSound()
  let armed = false
  let wasMuted: boolean | null = null

  // ---- State.
  let size: [number, number] = [0, 0]
  let shown = 0
  let lastInput = -99
  let wasPressed = false
  const lean = new THREE.Vector2() // tray normal's lean, as tan of the tilt along x and z
  const leanV = new THREE.Vector2()
  const sway = new THREE.Vector2()
  const up = new THREE.Vector3(0, 1, 0)
  const nrm = new THREE.Vector3()
  const gLocal = new THREE.Vector3()
  const qInv = new THREE.Quaternion()
  const m4 = new THREE.Matrix4()
  const mLocal = new THREE.Matrix4()
  const pv = new THREE.Vector3()
  const sv = new THREE.Vector3()
  const qq = new THREE.Quaternion()
  const dq = new THREE.Quaternion()
  const qc = new THREE.Quaternion()
  const pw = new THREE.Vector3()
  const axis = new THREE.Vector3()
  const ray = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const plane = new THREE.Plane()
  const hit = new THREE.Vector3()
  const camTarget = new THREE.Vector3(0, 0, 0.5)
  let camDist = 100
  const knocks: { v: number; x: number }[] = []

  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    out.resize(w, h)
    const s = Math.min(1, Math.sqrt(2.0e6 / (w * h)))
    const sw = Math.max(4, Math.round(w * s))
    const sh = Math.max(4, Math.round(h * s))
    hdr.setSize(sw, sh)
    bloomA.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    bloomB.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    finalMat.uniforms.uRes.value.set(w, h)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    camera.aspect = w / h
    camera.fov = 28
    camera.updateProjectionMatrix()
    // Fit the tray: its height on wide screens, its width on tall ones.
    const half = HW + WALL + 0.4
    const tanV = Math.tan(THREE.MathUtils.degToRad(14))
    const tanH = tanV * camera.aspect
    camDist = Math.max((half * 0.98) / tanV, (half * 1.05) / tanH)
  }

  function step(dt: number, gx: number, gz: number) {
    const ROLL = 5 / 7
    for (const mb of marbles) {
      // Hops fall back with full gravity; rolling feels 5/7 of the slope.
      if (mb.y > 0 || mb.vy > 0) {
        mb.vy -= 981 * dt
        mb.y += mb.vy * dt
        if (mb.y <= 0) {
          if (mb.vy < -14) knocks.push({ v: -mb.vy * 0.25, x: mb.x })
          mb.y = 0
          mb.vy = mb.vy < -12 ? -mb.vy * 0.35 : 0
        }
      }
      mb.vx += gx * ROLL * dt
      mb.vz += gz * ROLL * dt
      // Rolling resistance on oiled wood, plus a little air.
      const sp = Math.hypot(mb.vx, mb.vz)
      if (sp > 0) {
        const dec = Math.min(sp, (7 + sp * 0.06) * dt)
        mb.vx -= (mb.vx / sp) * dec
        mb.vz -= (mb.vz / sp) * dec
      }
      mb.x += mb.vx * dt
      mb.z += mb.vz * dt
      // Walls.
      const lx = HW - mb.r
      const lz = HD - mb.r
      if (mb.x < -lx || mb.x > lx) {
        mb.x = THREE.MathUtils.clamp(mb.x, -lx, lx)
        if (Math.abs(mb.vx) > 4) knocks.push({ v: Math.abs(mb.vx) * 0.05, x: mb.x })
        mb.vx *= -0.5
      }
      if (mb.z < -lz || mb.z > lz) {
        mb.z = THREE.MathUtils.clamp(mb.z, -lz, lz)
        if (Math.abs(mb.vz) > 4) knocks.push({ v: Math.abs(mb.vz) * 0.05, x: mb.x })
        mb.vz *= -0.5
      }
    }
    // Marble on marble: push apart, then a nearly elastic impulse along the line of centres.
    for (let i = 0; i < N; i++) {
      const a = marbles[i]
      for (let j = i + 1; j < N; j++) {
        const b = marbles[j]
        const dx = b.x - a.x
        const dz = b.z - a.z
        const rr = a.r + b.r
        const d2 = dx * dx + dz * dz
        if (d2 >= rr * rr || d2 < 1e-8) continue
        const d = Math.sqrt(d2)
        const nx = dx / d
        const nz = dz / d
        const pen = rr - d
        const wa = b.m / (a.m + b.m)
        const wb = a.m / (a.m + b.m)
        a.x -= nx * pen * wa
        a.z -= nz * pen * wa
        b.x += nx * pen * wb
        b.z += nz * pen * wb
        const vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz
        if (vn < 0) {
          const j0 = (-(1 + 0.9) * vn) / (1 / a.m + 1 / b.m)
          a.vx -= (j0 / a.m) * nx
          a.vz -= (j0 / a.m) * nz
          b.vx += (j0 / b.m) * nx
          b.vz += (j0 / b.m) * nz
          if (-vn > 3) knocks.push({ v: -vn / 20, x: (a.x + b.x) / 2 })
        }
      }
    }
    // Turn each ball by its rolling, so the vanes and swirls tumble.
    for (const mb of marbles) {
      const sp = Math.hypot(mb.vx, mb.vz)
      if (sp < 1e-4 || mb.y > 0.05) continue
      axis.set(mb.vz, 0, -mb.vx).divideScalar(sp)
      dq.setFromAxisAngle(axis, (sp * dt) / mb.r)
      mb.q.premultiply(dq)
    }
  }

  function place() {
    tray.updateMatrixWorld(true)
    trayInv.value.copy(tray.matrixWorld).invert()
    const sd = new THREE.Vector3().copy(L).applyQuaternion(qInv.copy(tray.quaternion).invert())
    const along = Math.atan2(sd.x, sd.z)
    for (const mb of marbles) {
      const cy = FLOOR + mb.r + mb.y
      mLocal.compose(pv.set(mb.x, cy, mb.z), mb.q, sv.setScalar(mb.r))
      m4.multiplyMatrices(tray.matrixWorld, mLocal)
      if (mb.kind === "eye") glass.setMatrixAt(mb.slot, m4)
      else if (mb.kind === "tint") glass.setMatrixAt(counts.eye + mb.slot, m4)
      else if (mb.kind === "swirl") swirl.setMatrixAt(mb.slot, m4)
      else steel.setMatrixAt(mb.slot, m4)
    }
    // Pools sit right under each ball and fade as it hops.
    marbles.forEach((mb, i) => {
      const s = mb.r * 1.4
      mLocal.compose(pv.set(mb.x, FLOOR + 0.015, mb.z), qq.identity(), sv.set(s, 1, s))
      pools.setMatrixAt(i, mLocal)
      aPool.setXYZ(i, (mb.kind === "eye" || mb.kind === "tint" ? 0.62 : 0.85) * Math.exp(-mb.y / (mb.r * 0.6)), 0, 0)
    })
    // The sun focused by each glass ball lands around where the ray through
    // its centre meets the floor, in front of it, away from the sun. Its
    // shape and spread come from the traced maps, by the ball's height.
    const k = 1 / Math.max(sd.y, 0.2)
    qq.setFromAxisAngle(up, along)
    const H = CAUSTIC_HEIGHTS
    let gi = 0
    for (const mb of marbles) {
      if (mb.kind !== "eye" && mb.kind !== "tint") continue
      const hgt = mb.r + mb.y
      const hr = hgt / mb.r
      let si = 0
      while (si < H.length - 2 && hr > H[si + 1]) si++
      const sf = THREE.MathUtils.clamp((hr - H[si]) / (H[si + 1] - H[si]), 0, 1)
      const e0 = cmaps.extent[si]
      const e1 = cmaps.extent[si + 1]
      const ex = sf > 0.001 ? Math.max(e0.x, e1.x) : e0.x
      const ez = sf > 0.001 ? Math.max(e0.y, e1.y) : e0.y
      const cx = mb.x - sd.x * hgt * k
      const cz = mb.z - sd.z * hgt * k
      mLocal.compose(pv.set(cx, FLOOR + 0.02, cz), qq, sv.set(ex * mb.r, 1, ez * mb.r))
      const slot = mb.kind === "eye" ? mb.slot : counts.eye + mb.slot
      caustics.setMatrixAt(slot, mLocal)
      // Light that reaches the ball between the window's bars, through glass of its tint.
      pw.set(mb.x, FLOOR + hgt, mb.z).applyMatrix4(tray.matrixWorld)
      const lit = windowLight(pw, mb.r)
      aLit.setX(slot, lit)
      aCaus.setXYZ(slot, mb.tint.r * SUN_COL.r * lit, mb.tint.g * SUN_COL.g * lit, mb.tint.b * SUN_COL.b * lit)
      aCausInfo.setXYZW(slot, si + sf, ex, ez, mb.kind === "eye" ? 1 : 0)
      // From the traced frame (sun along +z) into the marble's own frame, for its vanes.
      qc.copy(mb.q).invert().multiply(qq)
      aCausQ.setXYZW(slot, qc.x, qc.y, qc.z, qc.w)
      gi++
    }
    for (const im of [glass, swirl, steel, pools, caustics]) im.instanceMatrix.needsUpdate = true
    aPool.needsUpdate = true
    aCaus.needsUpdate = gi > 0
    aLit.needsUpdate = gi > 0
    aCausInfo.needsUpdate = gi > 0
    aCausQ.needsUpdate = gi > 0
  }

  const compileFor = async (root: THREE.Object3D, cam: THREE.Camera, target: THREE.WebGLRenderTarget | null) => {
    renderer.setRenderTarget(target)
    await renderer.compileAsync(root, cam)
  }

  place()

  return {
    async prepare() {
      if (size[0] === 0) resize(1280, 800)
      await compileFor(scene, camera, hdr)
      const post = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
        const qm = new THREE.Mesh(fsQuad.geometry, mat)
        qm.frustumCulled = false
        return compileFor(qm, fsCam, rt)
      }
      await Promise.all([post(brightMat, bloomA), post(blurMat, bloomB), post(finalMat, out.target)])
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const tiltK = inputs.controls.tilt ?? 1
      const pressed = inputs.pressed ?? false
      const live = (inputs.pointer ?? 0) > 0.05 || pressed
      if (live) lastInput = t

      // Where the pointer meets the tray's rim plane.
      ndc.set(inputs.mouse[0] * 2 - 1, 1 - inputs.mouse[1] * 2)
      ray.setFromCamera(ndc, camera)
      plane.set(up, -(tray.position.y + FLOOR))
      const got = ray.ray.intersectPlane(plane, hit) !== null

      // The tray leans toward your hand; idle, it leans slowly round.
      const idle = THREE.MathUtils.smoothstep(t - lastInput, 1.5, 4)
      let tx = 0
      let tz = 0
      if (got && live) {
        tx = THREE.MathUtils.clamp(hit.x / (HW * 1.1), -1, 1)
        tz = THREE.MathUtils.clamp(hit.z / (HD * 1.1), -1, 1)
      }
      // Idle: rocked gently by an unseen hand, so the marbles slosh back and forth.
      const ix = Math.sin(t * 0.86) * 0.15 + Math.sin(t * 0.31 + 2.0) * 0.02
      const iz = Math.sin(t * 0.67 + 1.3) * 0.12 + Math.sin(t * 0.23) * 0.02
      tx = THREE.MathUtils.lerp(tx, ix, idle)
      tz = THREE.MathUtils.lerp(tz, iz, idle)
      const len = Math.hypot(tx, tz)
      if (len > 1) {
        tx /= len
        tz /= len
      }
      const maxTan = Math.tan(THREE.MathUtils.degToRad(3.5)) * tiltK
      // A springy lean, so a quick move tips the tray and it settles.
      leanV.x += ((tx * maxTan - lean.x) * 60 - leanV.x * 11) * dt
      leanV.y += ((tz * maxTan - lean.y) * 60 - leanV.y * 11) * dt
      lean.addScaledVector(leanV, dt)
      nrm.set(lean.x, 1, lean.y).normalize()
      tray.quaternion.setFromUnitVectors(up, nrm)

      // Press: rap the tray where you pressed; the marbles near it hop.
      if (pressed && !wasPressed) {
        armed = true
        sound.wake()
        if (got) {
          for (const mb of marbles) {
            const dx = mb.x - hit.x
            const dz = mb.z - hit.z
            const d2 = dx * dx + dz * dz
            const f = Math.exp(-d2 / 180)
            mb.vy += 20 + 55 * f * (0.7 + rand() * 0.6)
            const d = Math.sqrt(d2) + 0.5
            const kick = 22 * f
            mb.vx += (dx / d) * kick + (rand() - 0.5) * 6
            mb.vz += (dz / d) * kick + (rand() - 0.5) * 6
          }
          knocks.push({ v: 2.2, x: hit.x })
        }
      }
      wasPressed = pressed

      // Gravity in the tray's own frame.
      gLocal.set(0, -981, 0).applyQuaternion(qInv.copy(tray.quaternion).invert())
      const sub = 4
      for (let i = 0; i < sub; i++) step(dt / sub, gLocal.x, gLocal.z)
      place()

      // Sound: the few hardest knocks this frame.
      const muted = (inputs.controls.muted ?? 0) > 0.5
      if (wasMuted === true && !muted) armed = true
      wasMuted = muted
      const volume = armed && !muted ? (inputs.controls.volume ?? 0.6) : 0
      sound.update(volume)
      if (volume > 0 && knocks.length) {
        knocks.sort((a, b) => b.v - a.v)
        for (let i = 0; i < Math.min(3, knocks.length); i++) sound.clack(knocks[i].v, THREE.MathUtils.clamp(knocks[i].x / 22, -1, 1))
      }
      knocks.length = 0

      // Camera: high over the front of the tray, swaying a touch with the hand.
      const sx = live ? (inputs.mouse[0] - 0.5) * 2 : Math.sin(t * 0.09) * 0.4
      const sy = live ? (inputs.mouse[1] - 0.5) * 2 : 0
      sway.x += (sx - sway.x) * (1 - Math.exp(-dt * 1.5))
      sway.y += (sy - sway.y) * (1 - Math.exp(-dt * 1.5))
      const el = THREE.MathUtils.degToRad((camera.aspect < 1 ? 56 : 45) + sway.y * 2)
      const az = THREE.MathUtils.degToRad(sway.x * 3)
      camera.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(camDist).add(camTarget)
      camera.lookAt(camTarget)
      camera.updateMatrixWorld()

      renderer.setRenderTarget(hdr)
      renderer.render(scene, camera)
      pass(brightMat, bloomA)
      blurMat.uniforms.tSrc.value = bloomA.texture
      blurMat.uniforms.uDir.value.set(1 / bloomA.width, 0)
      pass(blurMat, bloomB)
      blurMat.uniforms.tSrc.value = bloomB.texture
      blurMat.uniforms.uDir.value.set(0, 1 / bloomA.height)
      pass(blurMat, bloomA)
      shown += dt
      finalMat.uniforms.uFade.value = THREE.MathUtils.smoothstep(shown, 0.02, 0.6)
      finalMat.uniforms.uTime.value = t
      pass(finalMat, out.target)
      out.draw()
    },
    dispose() {
      sound.dispose()
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
        else mat?.dispose()
      })
      for (const g of trayGeos) g.dispose()
      env.dispose()
      atlas.dispose()
      for (const rt of [hdr, bloomA, bloomB]) rt.dispose()
      for (const mm of [brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      out.dispose()
      renderer.dispose()
    },
  }
}
