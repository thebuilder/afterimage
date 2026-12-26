import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { compileAhead, openRenderer, pen } from "../three/ahead"
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { softShadow } from "../three/shadow"
import { smoothOut } from "../three/smooth"
import { Snow, groundY, type Roof } from "./snow"

/**
 * Snow Globe. A water-filled glass globe on a turned walnut base, on a desk by
 * a window on a snowy evening. Inside, a little village under snow with its
 * windows lit. Press and the globe comes up in your hand; shake it and the
 * snow swirls, then drifts back down onto the roofs while the swirl slowly
 * dies away.
 *
 * The glass is a transmissive sphere: three.js draws the opaque scene once
 * into a texture and the sphere refracts it, so the village is magnified and
 * the window behind is bent and flipped at the rim, as in a real globe. The
 * snow is simulated in the globe's frame: what moves the water is the change
 * in the globe's velocity, never the pointer itself.
 */

// ---- The room, to the globe's own scale. The glass is 12 cm across and 2 units
// wide, so a unit is 6 cm: a mug is 8 cm wide, a book 20 cm tall, a taper 2 cm
// thick, a window pane 30 cm. Whatever is added here has to be measured the
// same way, or the globe turns into a fishbowl next to dollhouse furniture.
const WZ = -7 // the room side of the wall
const DEPTH = 1.5 // how deep the window sits in it
const X0 = -7.4, X1 = 11.6, Y0 = 0.16, Y1 = 14 // the opening
const FZ = WZ - DEPTH + 0.3 // the window frame
const TY = 5.6 // the bar across, between the lower panes and the upper
const POST = -3.45 // where the two casements close, clear of the globe so it has the night behind it
const BARS = [POST, 4.1] // the post, then a glazing bar
const HALF = [0.47, 0.17] // half as wide as each of them
const DESK_BACK = -6
const MUG = { z: -4.7, r: 0.7, h: 1.58 }
const CANDLE = { k: 2.9, flame: 1.95 } // flame: how high it burns
const BOOKS = { w: 2.1, d: 3.3, rot: 1.48, tops: [0.54, 0.95, 1.25] }

/** A number as GLSL wants it. */
const gl = (x: number) => x.toFixed(4)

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
  gl_FragColor = vec4(min(c * max(l - uThreshold, 0.0) / max(l, 1e-4), vec3(40.0)), 1.0);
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

// Depth of field with an in-focus band around the globe, so the glass stays
// crisp and the window behind goes to soft discs.
const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tDepth; uniform sampler2D tBloom;
uniform vec2 uTexel; uniform vec2 uRes; uniform float uTime;
uniform float uNear; uniform float uFar; uniform float uFocus; uniform float uAperture; uniform float uBand;
uniform float uFade; uniform vec3 uFadeCol;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// Averaged as film would hold it, so one bright flake or flame never scatters grit.
vec3 soft(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
float viewZ(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
float coc(vec2 uv) {
  float z = viewZ(texture2D(tDepth, uv).x);
  return clamp(max(abs(1.0 / uFocus - 1.0 / z) - uBand, 0.0) * uAperture, 0.0, 22.0);
}
void main() {
  float c0 = coc(vUv);
  vec3 acc = soft(texture2D(tScene, vUv).rgb);
  float wsum = 1.0;
  if (c0 > 0.35) {
    float ang = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831;
    for (int i = 0; i < 28; i++) {
      float fi = float(i) + 0.5;
      float r = sqrt(fi / 28.0) * c0;
      float a = ang + fi * 2.39996;
      vec2 o = vec2(cos(a), sin(a)) * r * uTexel;
      float ci = coc(vUv + o);
      float w = smoothstep(r - 0.5, r + 0.5, ci + 0.5);
      acc += soft(texture2D(tScene, vUv + o).rgb) * w;
      wsum += w;
    }
  }
  vec3 c = acc / wsum;
  c /= max(1.0 - max(c.r, max(c.g, c.b)), 0.05);
  c += texture2D(tBloom, vUv).rgb * 0.08;
  c = aces(c * 1.0);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.72, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.5));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

// Across the street through the window: a blue-hour sky, snowy rooftops with
// lit windows, sodium street lamps, and snow falling in three layers.
const OUTSIDE_FRAG = /* glsl */ `
#define FRAME vec3(0.078, 0.066, 0.064)
uniform float uTime;
// 1 while drawn for the glass to refract: the glass sees the street as
// out of focus as the camera does, so everything is pre-blurred.
uniform float uSoft;
uniform vec3 uBall; // the middle of the glass
varying vec2 vP;
varying vec3 vOW;
float slab(float x, float a, float b, float s) { return smoothstep(a - s, a + s, x) * smoothstep(b + s, b - s, x); }
// The window wall as the glass sees it, out of focus like the street: the
// real one is left out of the picture the glass refracts.
vec3 windowWall(vec3 street, vec3 d) {
  vec2 f = (cameraPosition + d * ((${gl(FZ + 0.2)} - cameraPosition.z) / d.z)).xy;
  vec2 w = (cameraPosition + d * ((${gl(WZ + 0.2)} - cameraPosition.z) / d.z)).xy;
  float s = 0.10;
  float open = slab(f.x, ${gl(X0 + 0.5)}, ${gl(X1 - 0.5)}, s) * smoothstep(${gl(Y0 + 0.5)} - s, ${gl(Y0 + 0.5)} + s, f.y);
${BARS.map((x, i) => `  open *= 1.0 - slab(f.x, ${gl(x - HALF[i])}, ${gl(x + HALF[i])}, s);`).join("\n")}
  open *= 1.0 - slab(f.y, ${gl(TY - 0.17)}, ${gl(TY + 0.17)}, s);
  vec3 c = mix(FRAME, street, open);
  c = mix(FRAME * 0.88, c, smoothstep(${gl(Y0)} - s, ${gl(Y0)} + s, f.y));
  c = mix(FRAME * 1.25, c, smoothstep(${gl(Y0)} - s, ${gl(Y0)} + s, w.y));
  return mix(vec3(0.05, 0.043, 0.04), c, smoothstep(${gl(Y0 - 0.4)} - s, ${gl(Y0 - 0.4)} + s, w.y));
}
float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float roofAt(float x) {
  float i = floor(x / 7.0);
  float f = fract(x / 7.0);
  float base = 12.0 + 9.0 * h1(i);
  float gable = step(0.5, h1(i + 7.0)) * (1.0 - abs(f - 0.5) * 2.0) * 2.4;
  return base + gable;
}
vec3 street(vec2 p) {
  float sky = clamp((p.y + 4.0) / 40.0, 0.0, 1.0);
  vec3 col = mix(vec3(0.16, 0.2, 0.36), vec3(0.025, 0.045, 0.12), pow(sky, 0.7));
  // Houses across the street.
  float roof = roofAt(p.x);
  float bld = smoothstep(roof + 0.5, roof - 0.5, p.y);
  if (bld > 0.0) {
    vec3 skyC = col;
    float i = floor(p.x / 7.0);
    vec3 wall = mix(vec3(0.03, 0.032, 0.045), vec3(0.06, 0.045, 0.04), h1(i + 3.0));
    col = wall;
    // Snow lies along the roof line.
    col += vec3(0.12, 0.14, 0.2) * smoothstep(roof - 1.2, roof - 0.2, p.y);
    // Every house has its own windows: their size, their spacing, who is home.
    float hw = 7.0 / floor(3.0 + 3.0 * h1(i + 21.0)), hh = 2.1 + 0.9 * h1(i + 33.0);
    vec2 cell = vec2((p.x - i * 7.0) / hw, (p.y + 2.0 * h1(i + 5.0)) / hh);
    vec2 ci = floor(cell) + i * 13.0;
    vec2 cf = fract(cell);
    vec2 wd = (abs(cf - 0.5) - vec2(0.17 + 0.10 * h1(i + 41.0), 0.26 + 0.08 * h1(i + 43.0))) * vec2(hw, hh);
    float inWin = 1.0 - smoothstep(-0.10, 0.12, max(wd.x, wd.y));
    float who = h2(ci + 11.0);
    float lit = step(0.80 - 0.22 * h1(i + 51.0), who) * step(p.y, roof - 1.4);
    // A lamp somewhere in each room, curtains half across some of them.
    vec2 lq = (cf - vec2(0.35 + 0.3 * h2(ci + 3.0), 0.45)) * vec2(hw, hh);
    vec3 warm = mix(vec3(2.3, 1.15, 0.38), vec3(1.7, 1.30, 0.78), h2(ci + 5.0)) * (0.12 + 0.75 * h2(ci + 2.0) * h2(ci + 8.0)) * (0.55 + 0.9 * exp(-dot(lq, lq) * 2.5));
    warm *= mix(1.0, 0.45, step(0.6, h2(ci + 14.0)) * step(0.5, cf.x));
    col = mix(col, mix(vec3(0.03, 0.045, 0.08), warm, lit), inWin * smoothstep(roof - 0.6, roof - 1.6, p.y));
    col = mix(skyC, col, bld);
  }
  // Street lamps below.
  for (int k = 0; k < 4; k++) {
    float fk = float(k);
    vec2 c = vec2(-30.0 + fk * 20.0 + h1(fk) * 6.0, 4.0 + h1(fk + 9.0) * 2.0);
    float d = length(p - c);
    col += vec3(5.0, 3.0, 1.1) * exp(-d * d * 14.0) + vec3(0.25, 0.15, 0.05) * exp(-d * 0.45);
  }
  // Falling snow, lit by the lamps.
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    float sz = 1.6 - fl * 0.4;
    vec2 q = p / sz + vec2(sin(uTime * 0.4 + fl) * 0.6, uTime * (1.2 - fl * 0.25));
    q.x += sin(q.y * 0.35 + fl * 2.0) * 0.5;
    vec2 qi = floor(q);
    vec2 qf = fract(q) - 0.5;
    float o = h2(qi + fl * 17.0);
    vec2 j = vec2(h2(qi + 3.1), h2(qi + 7.7)) - 0.5;
    float d = length(qf - j * 0.7);
    // Big ones near, a scatter of small ones far off, none of them alike.
    float big = h2(qi + 23.0);
    col += vec3(0.55, 0.58, 0.66) * smoothstep(0.62, 0.95, o) * exp(-d * d * mix(260.0, 60.0, big * big)) * (0.5 + fl * 0.2);
  }
  return col;
}
void main() {
  vec3 od = vOW - cameraPosition, oc = uBall - cameraPosition;
  float off = length(oc - od * (dot(oc, od) / dot(od, od))), m = 1.0;
  vec2 at = vP;
  if (uSoft > 0.5 && uSoft < 1.5) {
    // A ball of water is a strong lens: it draws the window and the street
    // small, more and more so toward its edge. Up from the back of the desk,
    // so that what is seen past it still meets the wood.
    m = 1.75 + 1.1 * min(off * off, 2.0);
    od /= -od.z; oc /= -oc.z;
    float hy = -cameraPosition.y / (cameraPosition.z - ${gl(DESK_BACK)});
    od.xy = vec2(oc.x, hy) + (od.xy - vec2(oc.x, hy)) * m;
    at = cameraPosition.xy + od.xy * (cameraPosition.z + 60.0);
  }
  vec3 col = street(at);
  if (uSoft > 1.5) { gl_FragColor = vec4(min(col, vec3(4.0)), 1.0); return; }
  if (uSoft > 0.5) {
    // A disc of taps as wide as the camera's blur on the street, but only
    // behind the globe: nothing else of this picture is ever looked at.
    if (off < 1.5) {
    float a0 = h2(gl_FragCoord.xy) * 6.2831;
    for (int i = 0; i < 23; i++) {
      float fi = float(i) + h2(gl_FragCoord.yx + 31.0);
      float r = sqrt(fi / 23.0) * 1.1;
      float a = a0 + fi * 2.39996;
      col += street(at + vec2(cos(a), sin(a)) * r * m * 0.45);
    }
    col /= 24.0;
    }
    col = windowWall(col, od) * vec3(1.15, 1.15, 1.2);
  }
  gl_FragColor = vec4(col, 1.0);
}
`

async function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, rnd: () => number) => void | Promise<void>, srgb = true, seed = 7) {
  const c = document.createElement("canvas")
  c.width = w
  c.height = h
  const g = pen(c)
  let s = seed
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  await draw(g, rnd)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

/**
 * Walnut boards: each board its own tone, long wavy grain with cathedral
 * figure, open pores, and a second map for the varnish (wiped smears and
 * faint wear) used as roughness.
 */
async function walnutTextures() {
  const W = 2048, H = 1024, BOARD = 128
  const boards: number[] = []
  const map = await canvasTex(W, H, async (g, rnd) => {
    for (let y = 0; y < H; y += BOARD) {
      await breathe()
      const k = rnd()
      boards.push(k)
      const r = 52 + k * 26, gg = 30 + k * 15, b = 19 + k * 9
      g.fillStyle = `rgb(${r},${gg},${b})`
      g.fillRect(0, y, W, BOARD)
      // Heartwood bands along the board.
      for (let i = 0; i < 6; i++) {
        const yy = y + rnd() * BOARD
        const grd = g.createLinearGradient(0, yy - 20, 0, yy + 20)
        const a = 0.12 + rnd() * 0.2
        const dark = rnd() < 0.6
        grd.addColorStop(0, "rgba(0,0,0,0)")
        grd.addColorStop(0.5, dark ? `rgba(20,10,5,${a})` : `rgba(140,90,55,${a * 0.6})`)
        grd.addColorStop(1, "rgba(0,0,0,0)")
        g.fillStyle = grd
        g.fillRect(0, yy - 20, W, 40)
      }
      g.save()
      g.beginPath()
      g.rect(0, y, W, BOARD)
      g.clip()
      // Grain lines and a cathedral arch or two.
      for (let i = 0; i < 110; i++) {
        if (i % 20 === 0) await breathe()
        const y0 = y + rnd() * BOARD
        const amp = 2 + rnd() * 9
        // Whole waves across the sheet, so the grain runs on where it repeats.
        const freq = ((1 + Math.floor(rnd() * 2)) * Math.PI * 2) / W
        const ph = rnd() * 6.28
        g.strokeStyle = rnd() < 0.7 ? `rgba(16,8,4,${0.1 + rnd() * 0.3})` : `rgba(130,82,50,${0.06 + rnd() * 0.12})`
        g.lineWidth = 0.5 + rnd() * 1.8
        g.beginPath()
        for (let x = -10; x <= W + 10; x += 6) {
          const yy = y0 + Math.sin(x * freq + ph) * amp + Math.sin(x * freq * 3 + ph * 1.3) * amp * 0.3
          if (x === -10) g.moveTo(x, yy)
          else g.lineTo(x, yy)
        }
        g.stroke()
      }
      const cx = rnd() * W
      for (let i = 0; i < 9; i++) {
        g.strokeStyle = `rgba(14,7,3,${0.18 + rnd() * 0.2})`
        g.lineWidth = 1 + rnd()
        for (const at of [cx - W, cx, cx + W]) {
          g.beginPath()
          g.ellipse(at, y + BOARD * 0.5, 60 + i * 45, 8 + i * 6, 0, Math.PI * 0.05, Math.PI * 0.95)
          g.stroke()
        }
      }
      await breathe()
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = `rgba(8,4,2,${0.25 + rnd() * 0.35})`
        g.fillRect(rnd() * W, y + rnd() * BOARD, 1.5 + rnd() * 5, 0.8)
      }
      g.restore()
      // The joint between boards.
      g.fillStyle = "rgba(6,3,1,0.85)"
      g.fillRect(0, y, W, 2)
      g.fillStyle = "rgba(150,100,60,0.18)"
      g.fillRect(0, y + 2, W, 1)
    }
  })
  const rough = await canvasTex(
    512,
    256,
    (g, rnd) => {
      g.fillStyle = "rgb(70,70,70)"
      g.fillRect(0, 0, 512, 256)
      // Wiped, curving smears where a cloth went over the varnish.
      for (let i = 0; i < 60; i++) {
        g.strokeStyle = `rgba(${rnd() < 0.5 ? "110,110,110" : "50,50,50"},${0.03 + rnd() * 0.06})`
        g.lineWidth = 6 + rnd() * 26
        g.beginPath()
        const x = rnd() * 512, y = rnd() * 256, r = 30 + rnd() * 120
        g.arc(x, y, r, rnd() * 6, rnd() * 6 + 1.5)
        g.stroke()
      }
      for (let i = 0; i < 4000; i++) {
        g.fillStyle = `rgba(200,200,200,${rnd() * 0.12})`
        g.fillRect(rnd() * 512, rnd() * 256, 1, 1)
      }
    },
    false,
    11
  )
  return { map, rough }
}

/** Limewashed plaster: soft mottling and trowel marks. */
function plasterTexture() {
  return canvasTex(512, 512, (g, rnd) => {
    g.fillStyle = "rgb(128,128,128)"
    g.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 260; i++) {
      const x = rnd() * 512, y = rnd() * 512, r = 20 + rnd() * 90
      const grd = g.createRadialGradient(x, y, 0, x, y, r)
      const v = rnd() < 0.5 ? 0 : 255
      grd.addColorStop(0, `rgba(${v},${v},${v},${0.04 + rnd() * 0.05})`)
      grd.addColorStop(1, `rgba(${v},${v},${v},0)`)
      g.fillStyle = grd
      g.fillRect(x - r, y - r, r * 2, r * 2)
    }
    for (let i = 0; i < 90; i++) {
      g.strokeStyle = `rgba(255,255,255,${0.03 + rnd() * 0.04})`
      g.lineWidth = 8 + rnd() * 20
      g.beginPath()
      const x = rnd() * 512, y = rnd() * 512
      g.moveTo(x, y)
      g.quadraticCurveTo(x + 40 - rnd() * 80, y + 30, x + 80 - rnd() * 160, y + 10 - rnd() * 20)
      g.stroke()
    }
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `rgba(0,0,0,${rnd() * 0.12})`
      g.fillRect(rnd() * 512, rnd() * 512, 1, 1)
    }
  }, false, 5)
}

/** Heavy linen: a visible weave with slubs. */
function linenTexture() {
  return canvasTex(256, 256, (g, rnd) => {
    g.fillStyle = "rgb(150,150,150)"
    g.fillRect(0, 0, 256, 256)
    for (let y = 0; y < 256; y += 2) {
      g.fillStyle = `rgba(0,0,0,${0.08 + rnd() * 0.1})`
      g.fillRect(0, y, 256, 1)
    }
    for (let x = 0; x < 256; x += 2) {
      g.fillStyle = `rgba(255,255,255,${0.05 + rnd() * 0.08})`
      g.fillRect(x, 0, 1, 256)
    }
    for (let i = 0; i < 140; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? "0,0,0" : "255,255,255"},${0.08 + rnd() * 0.1})`
      if (rnd() < 0.5) g.fillRect(rnd() * 256, rnd() * 256, 10 + rnd() * 40, 1)
      else g.fillRect(rnd() * 256, rnd() * 256, 1, 10 + rnd() * 40)
    }
  }, false, 9)
}

/** Frost creeping in from a pane's lower edge and corners (alpha). */
function frostTexture() {
  return canvasTex(256, 256, (g, rnd) => {
    g.fillStyle = "rgba(255,255,255,0)"
    g.clearRect(0, 0, 256, 256)
    const grd = g.createLinearGradient(0, 256, 0, 150)
    grd.addColorStop(0, "rgba(255,255,255,0.55)")
    grd.addColorStop(1, "rgba(255,255,255,0)")
    g.fillStyle = grd
    g.fillRect(0, 0, 256, 256)
    for (const cx of [0, 256]) {
      const r = g.createRadialGradient(cx, 256, 0, cx, 256, 150)
      r.addColorStop(0, "rgba(255,255,255,0.5)")
      r.addColorStop(1, "rgba(255,255,255,0)")
      g.fillStyle = r
      g.fillRect(0, 0, 256, 256)
    }
    // Feathery crystals.
    for (let i = 0; i < 260; i++) {
      let x = rnd() * 256, y = 256 - Math.pow(rnd(), 2) * 110
      let a = -Math.PI / 2 + (rnd() - 0.5) * 2
      g.strokeStyle = `rgba(255,255,255,${0.15 + rnd() * 0.25})`
      g.lineWidth = 0.6
      g.beginPath()
      g.moveTo(x, y)
      for (let k = 0; k < 6; k++) {
        a += (rnd() - 0.5) * 0.8
        x += Math.cos(a) * 5
        y += Math.sin(a) * 5
        g.lineTo(x, y)
      }
      g.stroke()
    }
  }, true, 13)
}

/** Page edges for a book block. */
function pagesTexture() {
  return canvasTex(64, 256, (g, rnd) => {
    g.fillStyle = "rgb(222,210,184)"
    g.fillRect(0, 0, 64, 256)
    for (let y = 0; y < 256; y += 1) {
      g.fillStyle = `rgba(90,70,40,${rnd() * 0.18})`
      g.fillRect(0, y, 64, 1)
    }
  }, true, 17)
}

/** A leather label for a book's spine, its title stamped in gold. */
function labelTexture(title: string, ground: string) {
  return canvasTex(512, 96, (g) => {
    g.fillStyle = ground
    g.fillRect(0, 0, 512, 96)
    g.strokeStyle = g.fillStyle = "rgb(222,172,84)"
    g.lineWidth = 3
    g.strokeRect(8, 8, 496, 80)
    g.font = "600 40px Georgia, 'Times New Roman', serif"
    g.textAlign = "center"
    g.textBaseline = "middle"
    g.fillText(title, 256, 50, 460)
  }, true, 19)
}

/** A lit cottage window: warm glow, glazing bars, curtains. */
function windowTexture() {
  const c = document.createElement("canvas")
  c.width = 128
  c.height = 128
  const g = pen(c)
  g.fillStyle = "#000"
  g.fillRect(0, 0, 128, 128)
  const grd = g.createRadialGradient(64, 70, 4, 64, 64, 70)
  grd.addColorStop(0, "#fff0c8")
  grd.addColorStop(1, "#d98a3a")
  g.fillStyle = grd
  g.fillRect(14, 10, 100, 108)
  // Glazing bars and a curtain edge.
  g.fillStyle = "#2a1a10"
  g.fillRect(61, 10, 6, 108)
  g.fillRect(14, 58, 100, 6)
  g.fillStyle = "rgba(120,30,20,0.55)"
  g.fillRect(14, 10, 16, 108)
  g.fillRect(98, 10, 16, 108)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** A gabled roof as a prism with overhang, ridge along x. */
function roofGeometry(w: number, d: number, rise: number, over: number) {
  const hw = w / 2 + over
  const hd = d / 2 + over
  const th = 0.012
  const shape = new THREE.Shape()
  shape.moveTo(-hd, 0)
  shape.lineTo(0, rise)
  shape.lineTo(hd, 0)
  shape.lineTo(hd, -th)
  shape.lineTo(0, rise - th * 1.4)
  shape.lineTo(-hd, -th)
  shape.closePath()
  const g = new THREE.ExtrudeGeometry(shape, { depth: hw * 2, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 })
  g.translate(0, 0, -hw)
  g.rotateY(Math.PI / 2)
  return g
}

/** A fir: three snow-laden tiers on a short trunk, coloured per vertex. */
function firGeometry() {
  const parts: THREE.BufferGeometry[] = []
  const paint = (g: THREE.BufferGeometry, fn: (y: number, x: number, z: number) => [number, number, number]) => {
    const p = g.attributes.position
    const col = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) col.set(fn(p.getY(i), p.getX(i), p.getZ(i)), i * 3)
    g.setAttribute("color", new THREE.BufferAttribute(col, 3))
    return g
  }
  const trunk = new THREE.CylinderGeometry(0.012, 0.016, 0.08, 6)
  trunk.translate(0, 0.04, 0)
  parts.push(paint(trunk, () => [0.12, 0.07, 0.04]))
  // Five boughs, each a cone with a ragged, drooping hem and snow on its top.
  const tiers = [
    [0.105, 0.12, 0.05],
    [0.088, 0.11, 0.1],
    [0.07, 0.1, 0.15],
    [0.052, 0.09, 0.2],
    [0.034, 0.085, 0.25],
  ]
  tiers.forEach(([r, hgt, y], ti) => {
    const cone = new THREE.ConeGeometry(r, hgt, 18, 3)
    const p = cone.attributes.position
    for (let i = 0; i < p.count; i++) {
      const yy = p.getY(i)
      const k = (hgt / 2 - yy) / hgt // 0 at the tip, 1 at the hem
      const a = Math.atan2(p.getZ(i), p.getX(i))
      const rag = 1 + 0.16 * k * Math.sin(a * 9 + ti * 1.7) + 0.08 * k * Math.sin(a * 23 + ti)
      p.setX(i, p.getX(i) * rag)
      p.setZ(i, p.getZ(i) * rag)
      p.setY(i, yy - 0.018 * k * k * (0.5 + 0.5 * Math.sin(a * 9 + ti * 1.7)))
    }
    cone.translate(0, y + hgt / 2, 0)
    parts.push(
      paint(cone, (yy, x, z) => {
        const k = (yy - y) / hgt
        const n = Math.sin(x * 160 + ti) * Math.sin(z * 150) + 0.5 * Math.sin((x + z) * 310)
        const snow = THREE.MathUtils.smoothstep(k + n * 0.1, 0.3, 0.5)
        const sh = 0.75 + 0.25 * k
        return [(0.03 + snow * 0.84) * sh, (0.085 + snow * 0.8) * sh, (0.05 + snow * 0.88) * sh]
      })
    )
  })
  const g = mergeGeometries(parts.map((x) => x.toNonIndexed()))!
  g.computeVertexNormals()
  return g
}

export default async function createGlobe(canvas: HTMLCanvasElement): Promise<ThreeScene> {
  await breathe()
  const renderer = openRenderer(canvas, { depth: false, stencil: false, preserveDrawingBuffer: false })
  await breathe()
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.transmissionResolutionScale = 1

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.3, 120)

  // ---- Environment for reflections: a dark room, the window, the lamp.
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  const room = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.025, 0.022, 0.024), side: THREE.BackSide }))
  room.position.y = 2
  envScene.add(room)
  const winCard = new THREE.Mesh(new THREE.PlaneGeometry(9, 5), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.16, 0.22, 0.42) }))
  winCard.position.set(0, 3, -6.9)
  envScene.add(winCard)
  for (const x of [-2.3, 0, 2.3]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 5), new THREE.MeshBasicMaterial({ color: 0x050505 }))
    bar.position.set(x, 3, -6.85)
    envScene.add(bar)
  }
  const transom = new THREE.Mesh(new THREE.PlaneGeometry(9, 0.16), new THREE.MeshBasicMaterial({ color: 0x050505 }))
  transom.position.set(0, 4.2, -6.85)
  envScene.add(transom)
  const lampCard = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 6.5, 4) }))
  lampCard.position.set(-4.6, 5.2, 3.6)
  lampCard.lookAt(0, 1, 0)
  envScene.add(lampCard)
  // A second window behind the viewer: the arc it makes on the glass sells it.
  const backWin = new THREE.Mesh(new THREE.PlaneGeometry(5, 3.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 1.35, 2.0) }))
  backWin.position.set(2.5, 3.4, 6.9)
  backWin.rotation.y = Math.PI
  envScene.add(backWin)
  for (const x of [1.7, 3.3]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 3.2), new THREE.MeshBasicMaterial({ color: 0x040404 }))
    bar.position.set(x, 3.4, 6.85)
    bar.rotation.y = Math.PI
    envScene.add(bar)
  }
  const deskCard = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.09, 0.045, 0.025) }))
  deskCard.rotation.x = -Math.PI / 2
  deskCard.position.y = -1.9
  envScene.add(deskCard)
  await breathe()
  const env = pmrem.fromScene(envScene, 0.015).texture
  scene.environment = env
  await breathe()
  envScene.traverse((o) => {
    const m = o as THREE.Mesh
    m.geometry?.dispose()
    ;(m.material as THREE.Material | undefined)?.dispose()
  })

  // ---- Lights: a warm desk lamp raking from the left, cool window light behind.
  const lamp = new THREE.SpotLight(new THREE.Color(1.0, 0.78, 0.52), 150, 0, 0.62, 1, 2)
  lamp.position.set(-3.4, 4.4, 2.6)
  lamp.target.position.set(-0.4, 0.5, 0.3)
  lamp.castShadow = true
  lamp.shadow.mapSize.set(1024, 1024)
  lamp.shadow.camera.near = 2.5
  lamp.shadow.camera.far = 15
  lamp.shadow.bias = -0.0004
  lamp.shadow.normalBias = 0.015
  lamp.shadow.radius = 1.7
  scene.add(lamp, lamp.target)
  const back = new THREE.DirectionalLight(new THREE.Color(0.58, 0.68, 0.95), 0.42)
  back.position.set(0.5, 3, -6)
  scene.add(back)
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.23, 0.225, 0.28), new THREE.Color(0.08, 0.05, 0.03), 0.35))

  await breathe()
  // ---- Room: a walnut desk pushed against a deep window wall, curtains,
  // a couple of things on the desk, the street outside.
  const wood = await walnutTextures()
  await breathe()
  const deskMat = new THREE.MeshPhysicalMaterial({
    map: wood.map,
    roughnessMap: wood.rough,
    roughness: 0.75,
    metalness: 0,
    specularIntensity: 0,
    color: new THREE.Color(1.5, 1.38, 1.15),
    envMap: env,
    envMapIntensity: 0.12,
  })
  // What the varnish mirrors is worked out here: the window with its bars, the
  // lights across the street, and the globe standing on it, all softer the
  // farther they are from the wood.
  const street = new THREE.WebGLRenderTarget(256, 128, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  // Where the things on the desk stand (x, z). It depends on the screen's shape, see resize().
  const mugAt = new THREE.Vector2(3.2, MUG.z), candleAt = new THREE.Vector2(-2.6, -2.8), booksAt = new THREE.Vector2(-4.35, -4.8)
  const deskU = { uGlobe: { value: new THREE.Vector3() }, tStreet: { value: street.texture }, uMug: { value: mugAt }, uCandle: { value: candleAt }, uBooks: { value: booksAt } }
  deskMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, deskU)
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vDW;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vDW = (modelMatrix * vec4(position, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vDW; uniform vec3 uGlobe; uniform sampler2D tStreet;
float slab(float x, float a, float b, float s) { return smoothstep(a - s, a + s, x) * smoothstep(b + s, b - s, x); }
uniform vec2 uMug, uCandle, uBooks;
const vec2 BOOK_HALF = vec2(${gl(BOOKS.w / 2 + 0.08)}, ${gl(BOOKS.d / 2)});
vec2 inBooks(vec2 v) { return vec2(v.x * ${gl(Math.cos(BOOKS.rot))} - v.y * ${gl(Math.sin(BOOKS.rot))}, v.x * ${gl(Math.sin(BOOKS.rot))} + v.y * ${gl(Math.cos(BOOKS.rot))}); }
// Something round standing at a point: how far the ray passes from its middle,
// how soft it is by then, and how high up that is.
vec3 upright(vec3 p, vec3 r, vec2 at, float rough) {
  vec2 q = at - p.xz; float l = max(length(r.xz), 1e-4); vec2 f = r.xz / l;
  float b = max(dot(q, f), 0.0);
  return vec3(length(q - f * b) + (b > 0.0 ? 0.0 : 9.0), 0.012 + b * 0.10 * rough, p.y + r.y / l * b);
}
vec3 mirrored(vec3 p, vec3 r, float rough) {
  vec3 c = vec3(0.020, 0.017, 0.016);
  if (r.z < -0.01) {
    float t = (${gl(FZ)} - p.z) / r.z;
    vec3 h = p + r * t;
    float s = 0.03 + t * 0.10 * rough;
    float open = slab(h.x, ${gl(X0 + 0.4)}, ${gl(X1 - 0.4)}, s) * slab(h.y, ${gl(Y0 + 0.5)}, 13.0, s);
${BARS.map((x, i) => `    open *= 1.0 - slab(h.x, ${gl(x - HALF[i])}, ${gl(x + HALF[i])}, s);`).join("\n")}
    vec3 far = p + r * ((-60.0 - p.z) / r.z);
    c = mix(c, textureLod(tStreet, vec2(far.x / 90.0 + 0.5, (far.y + 20.5) / 50.0), 1.0 + 6.0 * rough).rgb * 1.3, open);
    // The sill, painted white.
    c += vec3(0.10, 0.11, 0.14) * slab(h.y, ${gl(Y0 - 0.35)}, ${gl(Y0 + 0.5)}, s) * slab(h.x, ${gl(X0 + 1.5)}, ${gl(X1)}, 0.9);
  }
  // The red curtain at its side, before the wall goes dark.
  if (r.z < -0.01) {
    vec3 k = p + r * ((${gl(WZ + 0.4)} - p.z) / r.z);
    c += vec3(0.075, 0.022, 0.014) * slab(k.x, -10.5, -5.1, 0.5) * slab(k.y, 0.0, 14.0, 0.3);
  }
  // The books, the mug and the candle, each standing on its own image.
  {
    vec2 e = inBooks(vec2(r.x, r.z)), q = inBooks(p.xz - uBooks);
    e += vec2(1e-4) * (step(0.0, e) * 2.0 - 1.0);
    vec2 a = (-BOOK_HALF - q) / e, z = (BOOK_HALF - q) / e, lo = min(a, z), hi = max(a, z);
    float tn = max(max(lo.x, lo.y), 0.0), tf = min(hi.x, hi.y), s = 0.03 + tn * 0.10 * rough;
    float by = p.y + r.y * tn;
    vec3 bc = mix(mix(vec3(0.012, 0.030, 0.026), vec3(0.075, 0.013, 0.011), smoothstep(-s, s, by - ${gl(BOOKS.tops[0])})), vec3(0.085, 0.066, 0.034), smoothstep(-s, s, by - ${gl(BOOKS.tops[1])}));
    c = mix(c, bc, smoothstep(-s, 3.0 * s, tf - tn) * step(0.0, tf) * slab(by, -0.2, ${gl(BOOKS.tops[2])}, s));
  }
  vec3 up = upright(p, r, uMug, rough);
  float uy = up.z - r.y / max(length(r.xz), 1e-4) * sqrt(max(${gl(MUG.r * MUG.r)} - up.x * up.x, 0.0));
  float mr = ${gl(MUG.r)} * mix(0.76, 1.0, smoothstep(-0.05, 0.3, uy));
  c = mix(c, mix(vec3(0.070, 0.042, 0.030), vec3(0.22, 0.23, 0.24) * (0.55 + 0.45 * smoothstep(0.0, 1.5, uy)), smoothstep(-0.06 - up.y, 0.06 + up.y, uy - 0.24)), smoothstep(mr + up.y, mr - up.y, up.x) * slab(uy, -0.2, ${gl(MUG.h)}, 0.03 + up.y));
  // The candle: stem, cup, then the wax with the light in it.
  up = upright(p, r, uCandle, rough);
  float cw = mix(0.14 + 0.20 * exp(-pow((up.z - 1.09) / 0.12, 2.0)) + 0.05 * exp(-pow((up.z - 0.45) / 0.1, 2.0)), 0.19, step(1.15, up.z));
  c = mix(c, mix(vec3(0.17, 0.095, 0.03), vec3(0.62, 0.36, 0.16), slab(up.z, 1.13, 1.67, 0.05)), smoothstep(cw + up.y, cw - up.y, up.x) * slab(up.z, -0.2, 1.67, 0.05));
  float dy = up.z - r.y / max(length(r.xz), 1e-4) * sqrt(max(0.6 - up.x * up.x, 0.0));
  c = mix(c, vec3(0.075, 0.040, 0.014), smoothstep(0.76 + 2.0 * up.y, 0.76 - 2.0 * up.y, up.x) * slab(dy, -0.2, 0.12, 0.07));
  {
    vec3 fl = vec3(uCandle.x, ${gl(CANDLE.flame)}, uCandle.y) - p; float fb = max(dot(fl, r), 0.0); vec3 fd = fl - r * fb; float fs = 0.09 + fb * 0.05 * rough;
    c += vec3(2.6, 1.25, 0.40) * exp(-(fd.x * fd.x + fd.z * fd.z + fd.y * fd.y * 0.2) / (fs * fs)) * smoothstep(8.5, 2.5, fb);
  }
  // The glass, then the turned foot with its collar.
  vec3 o = vec3(uGlobe.x, uGlobe.y + 1.12, uGlobe.z) - p;
  float b = max(dot(o, r), 0.0), d = length(o - r * b), sb = 0.02 + b * 0.12 * rough;
  float hy = p.y + r.y * b - uGlobe.y;
  c = mix(c, mix(vec3(0.24, 0.25, 0.27), vec3(0.035, 0.05, 0.09), smoothstep(0.65, 1.0, hy)), smoothstep(1.0 + sb, 1.0 - sb, d));
  vec2 q = uGlobe.xz - p.xz; float l = length(r.xz); vec2 f = r.xz / max(l, 1e-4);
  float bb = max(dot(q, f), 0.0), dd = length(q - f * bb);
  float y = p.y + r.y / max(l, 1e-4) * max(bb - sqrt(max(1.0 - dd * dd, 0.0)), 0.0) - uGlobe.y;
  float in1 = smoothstep(0.96 + sb, 0.96 - sb, dd) * step(0.01, bb);
  vec3 foot = mix(vec3(0.085, 0.026, 0.012), vec3(0.62, 0.42, 0.16), slab(y, 0.44, 0.56, 0.02 + sb));
  return mix(c, foot, in1 * slab(y, 0.0, 0.57, sb));
}`
      )
      .replace(
        "#include <opaque_fragment>",
        `{
    vec3 dv = normalize(vDW - cameraPosition);
    float smear = roughnessFactor / 0.75;
    vec3 dn = normalize(vec3((texture2D(map, vMapUv * 0.5).r - 0.2) * 0.012, 1.0, (smear - 0.28) * 0.05));
    vec3 dr = reflect(dv, dn);
    float fr = 0.035 + 0.90 * pow(1.0 - max(-dv.y, 0.0), 5.0);
    // The ball gathers the lamp into a warm pool inside its own shadow.
    vec2 ca = vDW.xz - uGlobe.xz - vec2(1.04, -0.79) * (1.12 + uGlobe.y) - vec2(0.42, -0.32);
    vec2 cl = vec2(dot(ca, vec2(0.794, -0.608)), dot(ca, vec2(0.608, 0.794)));
    vec3 pool = vec3(2.7, 1.7, 0.55) * exp(-dot(cl * vec2(1.7, 3.2), cl * vec2(1.7, 3.2))) + vec3(1.0, 0.62, 0.22) * exp(-dot(cl * vec2(0.9, 1.5), cl * vec2(0.9, 1.5)));
    pool /= 1.0 + 2.5 * uGlobe.y;
    // Sky and lamplight kept off the wood by the foot standing on it.
    float gap = length(vDW.xz - uGlobe.xz) - 1.0;
    float lift = clamp(uGlobe.y / 0.6, 0.0, 1.0);
    float shut = exp(-max(gap, 0.0) * mix(4.5, 1.4, lift)) * mix(0.82, 0.25, lift);
    outgoingLight *= 1.0 - shut;
    // And darker where the other things touch it, reflection and all.
    float touch = 1.0 - 0.6 * exp(-max(length(vDW.xz - uCandle) - 0.76, 0.0) * 9.0);
    touch *= 1.0 - 0.6 * exp(-max(length(vDW.xz - uMug) - ${gl(MUG.r * 0.8)}, 0.0) * 9.0);
    outgoingLight *= 1.0 - exp(-max(length(vDW.xz - uMug) - ${gl(MUG.r * 0.8)}, 0.0) * 3.4) * 0.6 - 0.35 * exp(-max(length(vDW.xz - uMug) - ${gl(MUG.r * 0.8)}, 0.0) * 14.0);
    outgoingLight *= 1.0 - 0.45 * exp(-max(length(vDW.xz - uCandle) - 0.72, 0.0) * 2.4) - 0.45 * exp(-max(length(vDW.xz - uCandle) - 0.76, 0.0) * 13.0);
    outgoingLight *= 1.0 - 0.8 * exp(-length(max(abs(inBooks(vDW.xz - uBooks)) - BOOK_HALF, 0.0)) * 3.2);
    outgoingLight += diffuseColor.rgb * pool;
    outgoingLight += mirrored(vDW, dr, 0.30 + smear * 0.45) * fr * 1.7 * mix(1.0, 0.5, shut) * touch;
  }
#include <opaque_fragment>`
      )
  }
  softShadow(deskMat)
  const desk = new THREE.Mesh(new THREE.PlaneGeometry(34, 13), deskMat)
  {
    // Boards run left to right; tile in the UVs.
    const uv = desk.geometry.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3.4, uv.getY(i) * 2.6)
  }
  desk.rotation.x = -Math.PI / 2
  desk.position.z = DESK_BACK + 6.5
  desk.receiveShadow = true
  scene.add(desk)

  await breathe()
  const plaster = await plasterTexture()
  plaster.repeat.set(0.1, 0.1)
  await breathe()
  const paint = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.62, 0.6, 0.55), map: plaster, roughness: 0.92, envMapIntensity: 0.4 })
  const wallShape = new THREE.Shape()
  wallShape.moveTo(-24, -4)
  wallShape.lineTo(24, -4)
  wallShape.lineTo(24, 20)
  wallShape.lineTo(-24, 20)
  wallShape.closePath()
  const hole = new THREE.Path()
  hole.moveTo(X0, Y0)
  hole.lineTo(X0, Y1)
  hole.lineTo(X1, Y1)
  hole.lineTo(X1, Y0)
  hole.closePath()
  wallShape.holes.push(hole)
  const wall = new THREE.Mesh(new THREE.ShapeGeometry(wallShape), paint)
  wall.position.z = WZ
  wall.receiveShadow = true
  scene.add(wall)
  const windowParts: THREE.Object3D[] = [wall]
  // The reveals: the wall's depth around the opening, so the window sits in it.
  const reveal = (w: number, h: number, x: number, y: number, rx: number, ry: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), paint)
    m.position.set(x, y, WZ - DEPTH / 2)
    m.rotation.set(rx, ry, 0)
    m.receiveShadow = true
    scene.add(m)
  }
  reveal(DEPTH, Y1 - Y0, X0, (Y0 + Y1) / 2, 0, Math.PI / 2)
  reveal(DEPTH, Y1 - Y0, X1, (Y0 + Y1) / 2, 0, -Math.PI / 2)
  reveal(X1 - X0, DEPTH, (X0 + X1) / 2, Y1, Math.PI / 2, 0)

  const frameMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.7, 0.68, 0.63), roughness: 0.5, envMapIntensity: 0.6 })
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material = frameMat) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
    b.position.set(x, y, z)
    b.castShadow = b.receiveShadow = true
    scene.add(b)
    windowParts.push(b)
    return b
  }
  // Inside sill: a painted board across the reveal with a rounded nose.
  const XM = (X0 + X1) / 2, YM = (Y0 + Y1) / 2, WIDE = X1 - X0, HIGH = Y1 - Y0
  const sill = box(WIDE + 0.8, 0.4, DEPTH + 0.2, XM, Y0 - 0.2, WZ - DEPTH / 2 + 0.1)
  sill.geometry.dispose()
  sill.geometry = new RoundedBoxGeometry(WIDE + 0.8, 0.4, DEPTH + 0.2, 3, 0.12)
  // Frame set back in the reveal: two casements closing on a post, each with
  // its own stiles and rails, and thinner bars between the panes.
  const FW = 0.5
  const bar = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const b = box(w, h, d, x, y, z)
    b.geometry.dispose()
    b.geometry = new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h) * 0.18)
  }
  await breathe()
  bar(FW, HIGH, 0.5, X0 + FW / 2, YM, FZ)
  bar(FW, HIGH, 0.5, X1 - FW / 2, YM, FZ)
  bar(WIDE, FW, 0.5, XM, Y1 - FW / 2, FZ)
  bar(WIDE, FW, 0.55, XM, Y0 + FW * 0.5, FZ)
  BARS.forEach((x, i) => bar(HALF[i] * 2, HIGH, i === 0 ? 0.6 : 0.4, x, YM, FZ))
  bar(0.34, HIGH, 0.2, POST, YM, FZ + 0.36) // the strip that covers the joint
  bar(WIDE, 0.34, 0.4, XM, TY, FZ)
  await breathe()
  // Glass with frost creeping in from each pane's lower edge.
  const frost = await frostTexture()
  const paneMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.75, 0.82, 0.95), map: frost, transparent: true, depthWrite: false, roughness: 0.35, envMapIntensity: 0.5 })
  const cols = [X0 + FW, ...BARS, X1 - FW]
  const rows = [Y0 + FW, TY, Y1 - FW]
  for (let c = 0; c < cols.length - 1; c++)
    for (let r = 0; r < 2; r++) {
      const w = cols[c + 1] - cols[c], h = rows[r + 1] - rows[r]
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), paneMat)
      p.position.set((cols[c] + cols[c + 1]) / 2, (rows[r] + rows[r + 1]) / 2, FZ - 0.02)
      scene.add(p)
    }

  // Curtains: heavy rust linen in deep folds, on a brass rod.
  const linen = await linenTexture()
  const curtainMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.52, 0.15, 0.09), map: linen, roughness: 0.95, side: THREE.DoubleSide, envMapIntensity: 0.3 })
  softShadow(curtainMat)
  curtainMat.vertexColors = true
  await breathe()
  const curtainGeo = (() => {
    const H = 6.35
    const g = new THREE.PlaneGeometry(2.4, H, 220, 30)
    const p = g.attributes.position as THREE.BufferAttribute
    const uv = g.attributes.uv as THREE.BufferAttribute
    const col = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i)
      const k = (y + H / 2) / H // 0 bottom, 1 top
      // Pleated tight at the heading, falling into fewer, deeper folds that
      // wander on the way down so no two are alike.
      const ph = x * 8.4 + Math.sin(x * 2.3 + 0.7) * 1.5 + Math.sin(y * 0.6 + x * 1.3) * 0.55 * (1 - k)
      const w = Math.sin(ph)
      // Round where a fold comes forward, narrow where it goes back.
      const fold = (Math.pow(0.5 + 0.5 * w, 0.75) - 0.5) * (0.17 + 0.17 * (1 - k)) * (0.75 + 0.25 * Math.sin(x * 1.7))
      const fine = Math.sin(ph * 2.7 + y * 0.8) * 0.014 * (0.4 + k)
      p.setZ(i, fold + fine)
      p.setX(i, x + Math.cos(ph) * 0.045 * (1 - k) + (Math.sin(y * 1.5 + 0.6) * 0.03 + Math.sin(y * 3.7) * 0.011) * (1 - k * 0.6))
      p.setY(i, y + (k < 0.01 ? w * 0.03 : 0))
      uv.setXY(i, uv.getX(i) * 6, uv.getY(i) * 14)
      // Light does not reach the bottom of a fold; the hem is doubled cloth.
      const ao = 0.42 + 0.58 * Math.pow(0.5 + 0.5 * w, 1.1)
      const hem = k < 0.045 ? 0.82 : 1
      col.set([ao * hem, ao * hem * (0.9 + 0.1 * ao), ao * hem * (0.86 + 0.14 * ao)], i * 3)
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3))
    g.computeVertexNormals()
    return g
  })()
  await breathe()
  for (const side of [-1, 1]) {
    const c = new THREE.Mesh(curtainGeo, curtainMat)
    // It hangs past the back of the desk, between it and the wall.
    c.position.set(XM + side * (WIDE / 2 + 0.4), -0.9 + 6.35 * 1.15, WZ + 0.62)
    c.scale.set(side * 2.3, 2.3, 2.0)
    c.castShadow = c.receiveShadow = true
    scene.add(c)
  }
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 26, 16), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.89, 0.72, 0.36), metalness: 1, roughness: 0.3 }))
  rod.rotation.z = Math.PI / 2
  rod.position.set(XM, 13.8, WZ + 0.42)
  scene.add(rod)

  // On the desk: two cloth-bound books and a glazed mug.
  const books = new THREE.Group(), candle = new THREE.Group(), mugGroup = new THREE.Group()
  scene.add(books, candle, mugGroup)
  const pages = await pagesTexture()
  const pageMat = new THREE.MeshStandardMaterial({ map: pages, roughness: 0.9 })
  const gilt = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.95, 0.7, 0.3), metalness: 1, roughness: 0.35, envMapIntensity: 1.4 })
  const book = (dx: number, y: number, dz: number, w: number, h: number, d: number, turn: number, col: THREE.Color, label: THREE.Texture) => {
    const g = new THREE.Group()
    const cloth = new THREE.MeshStandardMaterial({ color: col, map: linen, roughness: 0.8, envMapIntensity: 0.5 })
    const t = 0.055 // boards 3 mm thick
    const cover = new RoundedBoxGeometry(w, t, d, 3, 0.022)
    const top = new THREE.Mesh(cover, cloth)
    top.position.y = h - t / 2
    const bot = new THREE.Mesh(cover, cloth)
    bot.position.y = t / 2
    // The spine, rounded, with raised cords and a gilt line either side of each.
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(h / 2, h / 2, d, 24, 1, false, Math.PI, Math.PI), cloth)
    spine.rotation.x = Math.PI / 2
    spine.scale.set(0.35, 1, 1)
    spine.position.set(-w / 2 + 0.01, h / 2, 0)
    const parts = [top, bot, spine]
    for (const k of [-0.38, -0.2, 0.2, 0.38])
      for (const [o, r, len, m] of [[0, 1.05, 0.055, cloth], [0.06, 1.012, 0.018, gilt], [-0.06, 1.012, 0.018, gilt]] as const) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry((h / 2) * r, (h / 2) * r, len, 24, 1, false, Math.PI, Math.PI), m)
        band.rotation.x = Math.PI / 2
        band.scale.set(0.37, 1, 1)
        band.position.set(-w / 2 + 0.01, h / 2, d * k + o)
        parts.push(band)
      }
    // The label sits proud of the cloth, between the middle cords, reading along the spine.
    const lab = new THREE.Mesh(new THREE.CylinderGeometry((h / 2) * 1.015, (h / 2) * 1.015, d * 0.34, 24, 1, true, Math.PI * 1.2, Math.PI * 0.6), new THREE.MeshStandardMaterial({ map: label, roughness: 0.55, envMapIntensity: 0.6 }))
    {
      const uv = lab.geometry.attributes.uv as THREE.BufferAttribute
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), 1 - uv.getX(i))
    }
    lab.rotation.x = Math.PI / 2
    lab.scale.set(0.36, 1, 1)
    lab.position.set(-w / 2 + 0.01, h / 2, 0)
    parts.push(lab)
    const block = new THREE.Mesh(new THREE.BoxGeometry(w - 0.13, h - 2 * t, d - 0.16), pageMat)
    block.position.set(0.0, h / 2, 0)
    for (const m of [...parts, block]) {
      m.castShadow = m.receiveShadow = true
      g.add(m)
    }
    g.position.set(dx, y, dz)
    g.rotation.y = BOOKS.rot + turn
    books.add(g)
  }
  const labels = [labelTexture("THE WINTER ATLAS", "rgb(58,14,12)"), labelTexture("FIRESIDE TALES", "rgb(24,14,12)"), labelTexture("FIRST FROST", "rgb(40,26,14)")]
  await breathe()
  book(0, 0, 0, BOOKS.w, BOOKS.tops[0], BOOKS.d, 0, new THREE.Color(0.06, 0.15, 0.13), await labels[0])
  await breathe()
  book(-0.1, BOOKS.tops[0], 0, 1.9, BOOKS.tops[1] - BOOKS.tops[0], 2.95, 0.2, new THREE.Color(0.36, 0.06, 0.05), await labels[1])
  await breathe()
  book(0.12, BOOKS.tops[1], -0.05, 1.6, BOOKS.tops[2] - BOOKS.tops[1], 2.45, 0.04, new THREE.Color(0.42, 0.33, 0.17), await labels[2])

  // A candle in a brass stick, burning down.
  const flameVert = /* glsl */ `varying vec2 vQ; void main() { vQ = position.xy; vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); c.xy += position.xy * ${gl(CANDLE.k)}; gl_Position = projectionMatrix * c; }`
  const flameTime = { value: 0 }
  await breathe()
  // The flame itself holds its place in depth, so the lens keeps it whole; its glow does not.
  const flameMat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { uTime: flameTime },
    vertexShader: flameVert,
    fragmentShader: /* glsl */ `varying vec2 vQ; uniform float uTime;
void main() {
  vec2 q = vQ; q.x += (sin(uTime * 1.7) + 0.6 * sin(uTime * 2.9 + 1.0)) * 0.010 * smoothstep(-0.02, 0.16, q.y);
  // Round at the wick, drawn out to a point.
  float u = clamp((q.y + 0.035) / 0.205, 0.0, 1.0);
  float w = 0.0315 * pow(sin(3.14159 * pow(u, 0.62)), 0.85) * (1.0 - 0.35 * u);
  if (abs(q.x) > w) discard;
  float in1 = 1.0 - abs(q.x) / max(w, 1e-4);
  // Thin and orange at its skin, brightest above the middle, a dim hollow
  // round the wick and blue where it starts.
  vec3 c = mix(vec3(1.5, 0.42, 0.06), vec3(2.7, 1.5, 0.50), smoothstep(0.0, 0.75, in1));
  c = mix(c, vec3(0.95, 0.40, 0.10), smoothstep(0.35, 0.9, in1) * smoothstep(0.05, 0.005, q.y));
  c = mix(vec3(0.05, 0.12, 0.55), c, smoothstep(-0.03, 0.012, q.y));
  gl_FragColor = vec4(c, smoothstep(0.0, 0.30, in1) * mix(0.55, 1.0, smoothstep(-0.03, 0.03, q.y)));
}`,
  })
  const glowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: flameVert,
    fragmentShader: /* glsl */ `varying vec2 vQ;
void main() { vec2 q = vQ - vec2(0.0, 0.05); gl_FragColor = vec4(vec3(0.55, 0.26, 0.08) * exp(-dot(q, q) * 26.0) * smoothstep(0.5, 0.3, length(vQ)), 1.0); }`,
  })
  const waxGlow = await canvasTex(4, 64, (g) => {
    const grd = g.createLinearGradient(0, 0, 0, 64)
    grd.addColorStop(0, "rgb(235,235,235)")
    grd.addColorStop(0.35, "rgb(165,165,165)")
    grd.addColorStop(1, "rgb(70,70,70)")
    g.fillStyle = grd
    g.fillRect(0, 0, 4, 64)
  })
  waxGlow.wrapT = THREE.ClampToEdgeWrapping
  const candleLight = new THREE.PointLight(new THREE.Color(1, 0.62, 0.28), 5, 14, 2)
  {
    const g = new THREE.Group()
    const stickGeo = new THREE.LatheGeometry(
      [[0, 0], [0.24, 0], [0.262, 0.01], [0.27, 0.03], [0.266, 0.04], [0.256, 0.038], [0.245, 0.02], [0.13, 0.016], [0.1, 0.022], [0.07, 0.045], [0.05, 0.075], [0.044, 0.11], [0.062, 0.13], [0.072, 0.15], [0.062, 0.17], [0.046, 0.19], [0.042, 0.26], [0.05, 0.31], [0.078, 0.35], [0.112, 0.37], [0.116, 0.378], [0.112, 0.386], [0.075, 0.378], [0, 0.376]].map(([r, y]) => new THREE.Vector2(r, y)),
      64
    )
    // The stem and cup keep the flame's light off the dish round its foot.
    const sp = stickGeo.attributes.position
    const tone = new Float32Array(sp.count * 3)
    for (let i = 0; i < sp.count; i++) tone.fill(0.3 + 0.7 * THREE.MathUtils.smoothstep(sp.getY(i) > 0.05 ? 1 : Math.hypot(sp.getX(i), sp.getZ(i)), 0.12, 0.27), i * 3, i * 3 + 3)
    stickGeo.setAttribute("color", new THREE.BufferAttribute(tone, 3))
    const stickMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.93, 0.56, 0.17), vertexColors: true, metalness: 1, roughness: 0.27, envMapIntensity: 1.4 })
    // Brass keeps its colour at a glancing angle; three.js would turn the dish grey.
    stickMat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n  material.specularF90 = 0.2;")
    }
    const stick = new THREE.Mesh(stickGeo, stickMat)
    // A stub burnt halfway down: light soaks into the wax from the top, and a
    // few runs have set down its side.
    const TOP = 0.2
    const waxParts: THREE.BufferGeometry[] = [
      new THREE.LatheGeometry([[0.068, 0], [0.067, 0.05], [0.066, 0.1], [0.0665, 0.15], [0.066, TOP - 0.012], [0.062, TOP], [0.055, TOP - 0.002], [0.046, TOP - 0.016], [0.02, TOP - 0.024], [0, TOP - 0.025]].map(([r, y]) => new THREE.Vector2(r, y)), 40),
    ]
    for (const [a, len, w] of [[0.5, 0.11, 0.011], [0.95, 0.055, 0.008], [-0.7, 0.15, 0.012], [2.4, 0.09, 0.01], [-1.5, 0.045, 0.009]]) {
      const run = new THREE.CapsuleGeometry(w, len, 4, 10)
      run.translate(Math.sin(a) * 0.0635, TOP - 0.012 - len / 2, Math.cos(a) * 0.0635)
      const bead = new THREE.SphereGeometry(w * 1.16, 12, 10)
      bead.scale(1, 1.7, 0.9)
      bead.translate(Math.sin(a) * 0.0635, TOP - 0.014 - len, Math.cos(a) * 0.065)
      waxParts.push(run, bead)
    }
    const waxGeo = mergeGeometries(waxParts)!
    const wp = waxGeo.attributes.position, wuv = waxGeo.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < wuv.count; i++) wuv.setXY(i, 0.5, wp.getY(i) / TOP)
    const wax = new THREE.Mesh(waxGeo, new THREE.MeshStandardMaterial({ color: new THREE.Color(0.8, 0.7, 0.52), emissive: new THREE.Color(0.95, 0.42, 0.12), emissiveMap: waxGlow, roughness: 0.42 }))
    wax.position.y = 0.375
    const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0045, 0.05, 6), new THREE.MeshStandardMaterial({ color: 0x0a0605, roughness: 1 }))
    wick.position.y = 0.375 + TOP - 0.004
    wick.rotation.z = 0.18
    stick.castShadow = wax.castShadow = true
    const flame = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.5), flameMat)
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), glowMat)
    flame.position.y = glow.position.y = CANDLE.flame / CANDLE.k - 0.05
    candleLight.position.y = CANDLE.flame / CANDLE.k + 0.03
    g.add(stick, wax, wick, flame, glow, candleLight)
    g.scale.setScalar(CANDLE.k)
    candle.add(g)
  }
  await breathe()
  {
    const prof = [
      [0, 0.004],
      [0.13, 0],
      [0.15, 0.02],
      [0.165, 0.2],
      [0.168, 0.36],
      [0.1677, 0.367],
      [0.166, 0.373],
      [0.1625, 0.3765],
      [0.158, 0.3775],
      [0.1535, 0.3755],
      [0.151, 0.37],
      [0.1505, 0.36],
      [0.147, 0.2],
      [0.144, 0.04],
      [0, 0.03],
    ].map(([r, y]) => new THREE.Vector2(r, y))
    const glaze = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.55, 0.62, 0.66), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1 })
    // Dipped by hand: bare clay at the foot, the glaze thin and brown on the rim.
    glaze.vertexColors = true
    const dip = (geo: THREE.BufferGeometry, lift: number) => {
      const p = geo.attributes.position
      const col = new Float32Array(p.count * 3)
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i) + lift, a = Math.atan2(p.getZ(i), p.getX(i))
        const line = 0.062 + 0.008 * Math.sin(a * 2 + 1) + 0.004 * Math.sin(a * 5)
        const clay = lift ? 0 : 1 - THREE.MathUtils.smoothstep(y, line - 0.009, line + 0.009)
        const rim = lift ? 0 : THREE.MathUtils.smoothstep(y, 0.362, 0.374) * 0.6
        const k = Math.max(clay, rim)
        col.set([1 + (0.75 - 1) * k, 1 + (0.42 - 1) * k, 1 + (0.24 - 1) * k], i * 3)
      }
      geo.setAttribute("color", new THREE.BufferAttribute(col, 3))
      return geo
    }
    const fine: THREE.Vector2[] = []
    prof.forEach((a, i) => {
      const b = prof[i + 1]
      const n = b ? Math.ceil(a.distanceTo(b) / 0.012) : 1
      for (let k = 0; k < n; k++) fine.push(b ? a.clone().lerp(b, k / n) : a)
    })
    const mug = new THREE.Mesh(dip(new THREE.LatheGeometry(fine, 72), 0), glaze)
    const handle = new THREE.Mesh(dip(new THREE.TorusGeometry(0.085, 0.02, 14, 36, Math.PI * 1.2), 0.2), glaze)
    const cocoa = new THREE.Mesh(new THREE.CircleGeometry(0.15, 40), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.1, 0.045, 0.022), roughness: 0.2 }))
    cocoa.rotation.x = -Math.PI / 2
    cocoa.position.y = 0.325
    handle.rotation.z = -Math.PI * 0.6
    handle.position.set(0.16, 0.2, 0)
    const g = new THREE.Group()
    g.add(mug, handle, cocoa)
    mug.castShadow = handle.castShadow = true
    g.rotation.y = 2.4
    g.scale.setScalar(MUG.r / 0.1677)
    mugGroup.add(g)
  }

  const outMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSoft: { value: 0 }, uBall: { value: new THREE.Vector3() } },
    vertexShader: /* glsl */ `varying vec2 vP; varying vec3 vOW; void main() { vOW = (modelMatrix * vec4(position, 1.0)).xyz; vP = position.xy + vec2(0.0, 4.5); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: OUTSIDE_FRAG,
  })
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(170, 80), outMat)
  outside.position.set(0, 4.5, -60)
  scene.add(outside)

  // The glass refracts a copy of the opaque scene drawn before depth of
  // field, which would show the street and the window bars pin sharp
  // through the globe. When three.js draws that copy (any target other than
  // ours), the street switches to its blurred version with the window wall
  // painted into it, and the wall and window themselves are left out.
  outside.onBeforeRender = (r) => {
    const rt = r.getRenderTarget()
    outMat.uniforms.uSoft.value = rt === hdr ? 0 : rt === street ? 2 : 1
    outMat.uniformsNeedUpdate = true
  }
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0)
  const keep = new THREE.Matrix4()
  for (const o of windowParts) {
    o.onBeforeRender = (r) => {
      if (r.getRenderTarget() === hdr) return
      keep.copy(o.matrixWorld)
      o.matrixWorld.copy(hidden)
      o.onAfterRender = () => {
        o.matrixWorld.copy(keep)
        o.onAfterRender = () => {}
      }
    }
  }

  // ---- The globe: a group so lifting and tilting moves everything inside.
  const globe = new THREE.Group()
  scene.add(globe)
  const C_Y = 1.12 // centre of the glass above the desk
  const inner = new THREE.Group()
  inner.position.y = C_Y
  globe.add(inner)

  // Turned walnut base, lacquered, with a brass collar holding the glass.
  const prof = [
    [0, 0],
    [1.0, 0],
    [1.04, 0.012],
    [1.05, 0.05],
    [1.03, 0.09],
    [0.98, 0.11],
    [0.95, 0.15],
    [0.9, 0.24],
    [0.87, 0.34],
    [0.87, 0.4],
    [0.9, 0.43],
    [0.9, 0.46],
    [0.5, 0.46],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const baseMat = new THREE.MeshPhysicalMaterial({
    map: wood.map,
    color: new THREE.Color(0.9, 0.62, 0.5),
    roughness: 0.38,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 0.9,
  })
  const base = new THREE.Mesh(new THREE.LatheGeometry(prof, 96), baseMat)
  base.castShadow = true
  base.receiveShadow = true
  globe.add(base)
  const brass = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.89, 0.72, 0.36), metalness: 1, roughness: 0.28, envMapIntensity: 1.3 })
  const collarProf = [
    [0.8, 0.44],
    [0.88, 0.44],
    [0.9, 0.46],
    [0.9, 0.53],
    [0.87, 0.56],
    [0.81, 0.57],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const collar = new THREE.Mesh(new THREE.LatheGeometry(collarProf, 96), brass)
  collar.castShadow = true
  globe.add(collar)

  // Glass: refracts the opaque scene drawn once into a texture.
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0,
    roughness: 0.0,
    transmission: 1,
    ior: 1.5,
    thickness: 0.3,
    attenuationColor: new THREE.Color(0.9, 0.96, 1.0),
    attenuationDistance: 5,
    specularIntensity: 1,
    envMap: env,
    envMapIntensity: 0,
  })
  // The room mirrored in the glass, crisp: a tall window behind you, the
  // shaded desk lamp up to the left, soft at its edges, and the street window round the rim.
  glassMat.onBeforeCompile = (sh) => {
    sh.uniforms.uCandle = deskU.uCandle
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform vec2 uCandle;
float gslab(float x, float a, float b, float s) { return smoothstep(a - s, a + s, x) * smoothstep(b + s, b - s, x); }
vec3 roomIn(vec3 p, vec3 r) {
  vec3 c = vec3(0.030, 0.026, 0.026) + vec3(0.07, 0.035, 0.016) * smoothstep(0.1, -0.5, r.y);
  // The window behind you, up on the right shoulder of the ball, bent round it; dusk outside, a lit room below.
  vec3 wa = normalize(vec3(0.70, 0.60, 0.39)), wr = normalize(cross(vec3(0.0, 1.0, 0.0), wa)), wu = cross(wa, wr);
  float wd = dot(r, wa);
  if (wd > 0.2) {
    vec2 h = vec2(dot(r, wr), dot(r, wu)) / wd;
    float s = 0.018 + fwidth(h.y);
    float pane = gslab(h.x, -0.34, 0.34, s) * gslab(h.y, -0.52, 0.52, s);
    pane *= 1.0 - gslab(h.x, -0.022, 0.022, s); pane *= 1.0 - gslab(h.y, 0.10, 0.145, s); pane *= 1.0 - gslab(h.y, -0.24, -0.195, s);
    c += mix(vec3(1.2, 0.8, 0.5), vec3(0.85, 1.25, 2.3), smoothstep(-0.4, 0.3, h.y)) * pane * (0.55 + 0.45 * smoothstep(-0.5, 0.6, h.y + h.x * 0.4));
  }
  // The shade is a drum with light spilling out above and below.
  vec3 L = vec3(-4.6, 4.6, 3.4) - p; float b = dot(L, r);
  if (b > 0.0 && dot(L, r) > 0.9 * length(L)) {
    vec3 q = r * b - L; float ax = dot(q, normalize(cross(L, vec3(0.0, 1.0, 0.0)))), s = 0.30 + fwidth(ax);
    float wide = 0.62 - 0.18 * clamp(q.y / 0.7, -1.0, 1.0);
    float drum = smoothstep(wide + s, wide - s, abs(ax)) * gslab(q.y, -0.5, 0.5, s);
    c += vec3(5.2, 2.9, 1.15) * drum * (0.35 + 0.65 * exp(-dot(q, q) * 1.6));
    c += vec3(0.5, 0.26, 0.10) * exp(-dot(q, q) * 0.35);
  }
  if (r.z < -0.05) {
    vec3 h = p + r * ((${gl(FZ)} - p.z) / r.z);
    c += vec3(0.09, 0.12, 0.22) * gslab(h.x, ${gl(X0 + 0.4)}, ${gl(X1 - 0.4)}, 0.6) * smoothstep(${gl(Y0)}, ${gl(Y0 + 1)}, h.y) * smoothstep(20.0, 3.0, h.y);
  }
  // The candle beside it runs up the near edge as a warm line.
  vec3 fl = vec3(uCandle.x, ${gl(CANDLE.flame)}, uCandle.y) - p;
  c += vec3(3.4, 1.7, 0.55) * pow(max(dot(normalize(fl), r), 0.0), 26.0) + vec3(0.30, 0.14, 0.05) * pow(max(dot(normalize(fl), r), 0.0), 4.0);
  return c;
}
varying vec3 vGW;`
      )
      .replace(
        "#include <opaque_fragment>",
        `{
    vec3 gv = normalize(vGW - cameraPosition);
    vec3 gn = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    float gf = 0.045 + 0.955 * pow(1.0 - clamp(-dot(gn, gv), 0.0, 1.0), 5.0);
    outgoingLight = outgoingLight * (1.0 - 0.6 * gf) + roomIn(vGW, reflect(gv, gn)) * gf * 1.7;
  }
#include <opaque_fragment>`
      )
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGW;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vGW = (modelMatrix * vec4(position, 1.0)).xyz;")
  }
  await breathe()
  const glass = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96, 0, Math.PI * 2, 0, Math.PI * 0.8), glassMat)
  inner.add(glass)

  // Snowy mound.
  const SEG = 72
  const RINGS = 28
  const gp: number[] = []
  const gi: number[] = []
  await breathe()
  for (let r = 0; r <= RINGS; r++) {
    const rr = (r / RINGS) * 0.8
    for (let s = 0; s < SEG; s++) {
      const a = (s / SEG) * Math.PI * 2
      const x = Math.cos(a) * rr
      const z = Math.sin(a) * rr
      gp.push(x, groundY(x, z), z)
    }
  }
  for (let r = 0; r < RINGS; r++)
    for (let s = 0; s < SEG; s++) {
      const a = r * SEG + s
      const b = r * SEG + ((s + 1) % SEG)
      gi.push(a, b, a + SEG, b, b + SEG, a + SEG)
    }
  const groundGeo = new THREE.BufferGeometry()
  groundGeo.setAttribute("position", new THREE.Float32BufferAttribute(gp, 3))
  groundGeo.setIndex(gi)
  await breathe()
  groundGeo.computeVertexNormals()
  await breathe()
  const snowMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.86, 0.9, 0.97), roughness: 0.8, envMapIntensity: 0.6 })
  snowMat.onBeforeCompile = (sh) => {
    // Sparkle: a few facets catch the lamp.
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vLP = position;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLP;\nfloat gh(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }")
      .replace(
        "#include <aomap_fragment>",
        `#include <aomap_fragment>
  {
    vec3 cell = floor(vLP * 420.0);
    float g = gh(cell);
    float glint = step(0.985, g) * pow(max(dot(normal, normalize(vec3(-0.3, 0.6, 0.5) - normalize(vViewPosition))), 0.0), 6.0);
    totalEmissiveRadiance += vec3(1.6, 1.4, 1.1) * glint;
  }`
      )
  }
  const ground = new THREE.Mesh(groundGeo, snowMat)
  ground.receiveShadow = true
  ground.castShadow = true
  inner.add(ground)
  // The seam between the snow and the collar: a dark ring of shadow.
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.018, 8, 96), new THREE.MeshStandardMaterial({ color: 0x8a8f99, roughness: 0.9 }))
  lip.rotation.x = Math.PI / 2
  lip.position.y = -0.6
  inner.add(lip)

  // ---- The village.
  const roofs: Roof[] = []
  const winTex = windowTexture()
  const winMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 2.4, roughness: 0.4 })
  const snowRoof = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.9, 0.93, 0.98), roughness: 0.75 })
  const timber = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.18, 0.1, 0.06), roughness: 0.8 })
  const wallCols = [
    [0.62, 0.22, 0.16],
    [0.78, 0.6, 0.32],
    [0.85, 0.82, 0.74],
    [0.32, 0.42, 0.52],
    [0.55, 0.34, 0.22],
  ]
  const winGeo = new THREE.PlaneGeometry(1, 1)
  const addWin = (parent: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, ry = 0) => {
    const m = new THREE.Mesh(winGeo, winMat)
    m.position.set(x, y, z)
    m.scale.set(w, h, 1)
    m.rotation.y = ry
    parent.add(m)
  }
  const house = (x: number, z: number, rot: number, w: number, d: number, hgt: number, col: number) => {
    const g = new THREE.Group()
    const yb = groundY(x, z) - 0.02
    g.position.set(x, yb, z)
    g.rotation.y = rot
    const c = wallCols[col]
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), new THREE.MeshStandardMaterial({ color: new THREE.Color(c[0], c[1], c[2]), roughness: 0.85 }))
    body.position.y = hgt / 2
    body.castShadow = body.receiveShadow = true
    g.add(body)
    const rise = d * 0.42
    const roof = new THREE.Mesh(roofGeometry(w, d, rise, 0.018), snowRoof)
    roof.position.y = hgt
    roof.castShadow = roof.receiveShadow = true
    g.add(roof)
    const chim = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.07, 0.025), timber)
    chim.position.set(w * 0.25, hgt + rise * 0.7, -d * 0.18)
    chim.castShadow = true
    g.add(chim)
    // Front: door and two lit windows; sides one window each.
    const fz = d / 2 + 0.002
    addWin(g, -w * 0.25, hgt * 0.58, fz, w * 0.2, hgt * 0.26)
    addWin(g, w * 0.25, hgt * 0.58, fz, w * 0.2, hgt * 0.26)
    const door = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.16, hgt * 0.36), timber)
    door.position.set(0, hgt * 0.18 + 0.02, fz)
    g.add(door)
    addWin(g, w / 2 + 0.002, hgt * 0.55, 0, d * 0.22, hgt * 0.24, Math.PI / 2)
    addWin(g, -w / 2 - 0.002, hgt * 0.55, 0, d * 0.22, hgt * 0.24, -Math.PI / 2)
    inner.add(g)
    roofs.push({ x, z, hx: (w / 2 + 0.018), hz: d / 2 + 0.018, top: yb + hgt, ridge: rise, rot })
  }
  await breathe()
  house(-0.36, 0.12, 0.35, 0.17, 0.14, 0.12, 0)
  await breathe()
  house(0.38, 0.18, -0.4, 0.16, 0.13, 0.11, 1)
  house(-0.2, -0.38, 0.12, 0.15, 0.13, 0.13, 3)
  house(0.43, -0.2, -0.7, 0.14, 0.12, 0.1, 4)
  house(0.02, 0.38, 0.05, 0.13, 0.11, 0.09, 2)

  await breathe()
  // The church: nave, tower, spire, a lit rose window.
  {
    const x = 0.08, z = -0.12, rot = -0.15
    const g = new THREE.Group()
    const yb = groundY(x, z) - 0.02
    g.position.set(x, yb, z)
    g.rotation.y = rot
    const stone = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.8, 0.76, 0.68), roughness: 0.9 })
    const nave = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.15, 0.28), stone)
    nave.position.set(0, 0.075, -0.04)
    nave.castShadow = nave.receiveShadow = true
    g.add(nave)
    const nroof = new THREE.Mesh(roofGeometry(0.28, 0.17, 0.08, 0.015), snowRoof)
    nroof.rotation.y = Math.PI / 2
    nroof.position.set(0, 0.15, -0.04)
    nroof.castShadow = true
    g.add(nroof)
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.3, 0.09), stone)
    tower.position.set(0, 0.15, 0.13)
    tower.castShadow = tower.receiveShadow = true
    g.add(tower)
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.072, 0.2, 4), snowRoof)
    spire.position.set(0, 0.4, 0.13)
    spire.rotation.y = Math.PI / 4
    spire.castShadow = true
    g.add(spire)
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.05, 0.006), brass)
    cross.position.set(0, 0.52, 0.13)
    g.add(cross)
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.006, 0.006), brass)
    arm.position.set(0, 0.53, 0.13)
    g.add(arm)
    addWin(g, 0, 0.21, 0.177, 0.04, 0.06)
    addWin(g, 0, 0.08, 0.177, 0.035, 0.07)
    addWin(g, 0.087, 0.08, -0.04, 0.12, 0.05, Math.PI / 2)
    addWin(g, -0.087, 0.08, -0.04, 0.12, 0.05, -Math.PI / 2)
    inner.add(g)
    roofs.push({ x, z: z - 0.04, hx: 0.1, hz: 0.155, top: yb + 0.15, ridge: 0.08, rot: rot + Math.PI / 2 })
    roofs.push({ x: x + Math.sin(rot) * 0.13, z: z + Math.cos(rot) * 0.13, hx: 0.05, hz: 0.05, top: yb + 0.3, ridge: 0.15, rot })
  }

  await breathe()
  // Firs round the edge of the mound, and a few in the village.
  const firGeo = firGeometry()
  const firMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })
  const firSpots: [number, number, number][] = []
  {
    let s = 3
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + rnd() * 0.15
      const rr = 0.6 + rnd() * 0.12
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr
      // Leave the front open so the village shows.
      if (z > 0.35 && Math.abs(x) < 0.4) continue
      firSpots.push([x, z, 0.8 + rnd() * 0.6])
    }
    firSpots.push([-0.08, 0.2, 0.7], [0.22, -0.42, 0.9], [-0.48, -0.2, 1.1], [0.25, 0.4, 0.6])
  }
  await breathe()
  const firs = new THREE.InstancedMesh(firGeo, firMat, firSpots.length)
  {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    firSpots.forEach(([x, z, k], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 2.1)
      m.compose(new THREE.Vector3(x, groundY(x, z) - 0.01, z), q, new THREE.Vector3(k, k * (0.9 + (i % 3) * 0.12), k))
      firs.setMatrixAt(i, m)
    })
  }
  firs.castShadow = firs.receiveShadow = true
  inner.add(firs)

  // A street lamp by the church, with its pool of light on the snow.
  {
    const x = -0.12, z = 0.16
    const y = groundY(x, z)
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.16, 6), timber)
    post.position.set(x, y + 0.08, z)
    inner.add(post)
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4, 1.8) }))
    bulb.position.set(x, y + 0.17, z)
    inner.add(bulb)
    const pl = new THREE.PointLight(new THREE.Color(1, 0.7, 0.35), 0.12, 0.5, 2)
    pl.position.copy(bulb.position)
    inner.add(pl)
  }

  await breathe()
  // ---- Snow: instanced flakes, plus some silver glitter.
  const snow = new Snow(5600, roofs)
  const NGLIT = Math.floor(snow.n * 0.16)
  const NFLAKE = snow.n - NGLIT
  await breathe()
  const flakeGeo = new THREE.CircleGeometry(1, 9)
  const flakes = new THREE.InstancedMesh(
    flakeGeo,
    new THREE.MeshStandardMaterial({ color: new THREE.Color(0.95, 0.96, 1), emissive: new THREE.Color(0.13, 0.14, 0.17), roughness: 0.6, side: THREE.DoubleSide }),
    NFLAKE
  )
  const glitter = new THREE.InstancedMesh(
    flakeGeo,
    new THREE.MeshStandardMaterial({ color: new THREE.Color(0.95, 0.92, 0.85), emissive: new THREE.Color(0.14, 0.13, 0.11), metalness: 0.75, roughness: 0.2, side: THREE.DoubleSide, envMapIntensity: 2.2 }),
    NGLIT
  )
  flakes.frustumCulled = glitter.frustumCulled = false
  inner.add(flakes, glitter)

  // The street, small and soft, for the desk to mirror.
  const streetScene = new THREE.Scene()
  const streetCard = new THREE.Mesh(new THREE.PlaneGeometry(90, 50), outMat)
  streetCard.onBeforeRender = outside.onBeforeRender
  streetCard.position.y = 20 - 4.5
  streetScene.add(streetCard)
  const streetCam = new THREE.OrthographicCamera(-45, 45, 25, -25, 0, 10)
  streetCam.position.set(0, 15.5, 5)

  // ---- Post.
  const out = smoothOut(renderer)
  const hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true })
  hdr.depthTexture = new THREE.DepthTexture(4, 4)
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
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.6 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: hdr.texture },
    tDepth: { value: hdr.depthTexture },
    tBloom: { value: bloomA.texture },
    uTexel: { value: new THREE.Vector2() },
    uRes: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uNear: { value: camera.near },
    uFar: { value: camera.far },
    uFocus: { value: 5 },
    uAperture: { value: 60 },
    uBand: { value: 0.04 },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(0.04, 0.05, 0.08) },
  })

  // ---- State.
  let size: [number, number] = [0, 0]
  let shown = 0
  const par = new THREE.Vector2()
  const look = new THREE.Vector3()
  const ray = new THREE.Vector3()
  const hand = new THREE.Vector3()
  const grab = new THREE.Vector3()
  const gPos = new THREE.Vector3()
  const gVel = new THREE.Vector3()
  const gPrevVel = new THREE.Vector3()
  const target = new THREE.Vector3()
  const tilt = new THREE.Vector2()
  const tiltVel = new THREE.Vector2()
  const tmp = new THREE.Vector3()
  const qInv = new THREE.Quaternion()
  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const sc = new THREE.Vector3()
  const pos3 = new THREE.Vector3()
  const axis = new THREE.Vector3()
  let wasPressed = false
  let held = 0
  let lastInput = -99
  let idleShakeAt = 1.0
  let idleShake = -1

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
    finalMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    finalMat.uniforms.uRes.value.set(w, h)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    const aspect = w / h
    camera.aspect = aspect
    // Keep the globe a good size on every screen: at least 33 degrees across.
    const tallR = 1 - THREE.MathUtils.smoothstep(aspect, 0.6, 1.25)
    const hfov = THREE.MathUtils.degToRad(46 - tallR * 23)
    const vfovFromH = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / aspect))
    camera.fov = Math.max(31, vfovFromH)
    camera.updateProjectionMatrix()
    // The mug runs out of the frame on purpose, never just touching its edge.
    const look0 = Math.atan2(-1.05 * (1 - tallR) - 0.3, 6.3 + tallR * 0.5)
    const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect)
    const edge = 0.3 + Math.tan(look0 + half) * (6.3 + tallR * 0.5 - MUG.z)
    mugAt.x = edge > 4.3 ? 3.3 : Math.max(edge - 0.35, 2.56 - 0.35 * (1 - tallR))
    // On a phone the candle steps back into the gap beside the globe and the
    // books, which would only show a corner, are off to the side.
    candleAt.set(-2.8 + 0.47 * tallR, -2.8 - 2.2 * tallR)
    booksAt.x = -4.35 - 3 * Math.min(1, tallR * 2)
    mugGroup.position.set(mugAt.x, 0, mugAt.y)
    candle.position.set(candleAt.x, 0, candleAt.y)
    books.position.set(booksAt.x, 0, booksAt.y)
  }

  return {
    async prepare(w, h) {
      resize(w, h)
      await compileAhead(renderer, [
        [scene, camera, hdr],
        [streetScene, streetCam, street],
        [brightMat, fsCam, bloomA],
        [blurMat, fsCam, bloomB],
        [finalMat, fsCam, out.target],
        out.pass,
      ])
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const vigour = inputs.controls.vigour ?? 1
      const blur = inputs.controls.focus ?? 1
      outMat.uniforms.uTime.value = t

      // Camera: a little above the desk, the globe right of centre on wide
      // screens and high in the frame on tall ones.
      const aspect = w / h
      const tall = 1 - THREE.MathUtils.smoothstep(aspect, 0.6, 1.25)
      const kPar = 1 - Math.exp(-dt * 1.5)
      par.x += (inputs.mouse[0] - 0.5 - par.x) * kPar
      par.y += (inputs.mouse[1] - 0.5 - par.y) * kPar
      camera.position.set(0.3 + par.x * 0.35, 2.15 + par.y * 0.2 + tall * 0.2, 6.3 + tall * 0.5)
      look.set(-1.05 * (1 - tall) + par.x * 0.15, 1.1 - tall * 0.05, 0)
      camera.lookAt(look)
      camera.updateMatrixWorld()

      // The hand, on the vertical plane through the globe.
      ray.set(inputs.mouse[0] * 2 - 1, 1 - inputs.mouse[1] * 2, 0.5).unproject(camera).sub(camera.position).normalize()
      hand.copy(camera.position).addScaledVector(ray, -camera.position.z / ray.z)
      const pressed = inputs.pressed ?? false
      if (pressed || (inputs.pointer ?? 0) > 0.05) lastInput = t
      if (pressed && !wasPressed) {
        grab.copy(gPos).sub(hand)
        held = 0
        idleShake = -1
      }
      wasPressed = pressed

      // Idle: give it a shake now and then once the snow has mostly settled.
      if (!pressed && t - lastInput > 6 && t > idleShakeAt && idleShake < 0 && snow.airborne() < 0.25) idleShake = 0
      if (idleShake >= 0) {
        idleShake += dt
        if (idleShake > 1.6) {
          idleShake = -1
          idleShakeAt = t + 14
        }
      }

      // Where the globe wants to be: in your hand while pressed, lifted a
      // little; back on the desk otherwise.
      if (pressed) {
        held += dt
        target.copy(hand).add(grab)
        target.y += 0.35 * Math.min(1, held / 0.18)
        target.x = THREE.MathUtils.clamp(target.x, -1.35, 1.7)
        target.y = THREE.MathUtils.clamp(target.y, 0, 0.52)
        target.z = 0
        // Held still, the wrist keeps it turning so the snow never drops at once.
        const still = Math.exp(-gVel.lengthSq() * 0.35) * Math.min(1, held / 0.4)
        target.x += Math.sin(held * 7.5) * 0.07 * still
        target.y += Math.cos(held * 7.5) * 0.045 * still
      } else if (idleShake >= 0) {
        const k = Math.sin(Math.min(1, idleShake / 1.6) * Math.PI)
        target.set(Math.sin(idleShake * 19) * 0.22 * k, 0.22 * k + Math.abs(Math.sin(idleShake * 19)) * 0.05 * k, 0)
      } else target.set(0, 0, 0)

      // Spring toward it: stiff while held, so a shake follows the hand.
      gPrevVel.copy(gVel)
      const sub = 4
      const hdt = dt / sub
      const kS = pressed || idleShake >= 0 ? 260 : 70
      const cS = 2 * Math.sqrt(kS) * (pressed ? 0.75 : 0.95)
      for (let i = 0; i < sub; i++) {
        tmp.subVectors(target, gPos).multiplyScalar(kS).addScaledVector(gVel, -cS)
        gVel.addScaledVector(tmp, hdt)
        gPos.addScaledVector(gVel, hdt)
        if (gPos.y < 0) {
          gPos.y = 0
          if (gVel.y < 0) gVel.y = 0
        }
      }
      // Tilt with the motion, like a globe swung by its base.
      const tx = THREE.MathUtils.clamp(-gVel.x * 0.09, -0.4, 0.4) * (gPos.y > 0.01 ? 1 : 0.2) - (pressed ? 0.13 * Math.min(1, held / 0.25) : 0)
      const tz = THREE.MathUtils.clamp(gVel.y * 0.04, -0.2, 0.2) * (gPos.y > 0.01 ? 1 : 0.2) + (pressed ? 0.07 : 0)
      tiltVel.x += ((tx - tilt.x) * 90 - tiltVel.x * 12) * dt
      tiltVel.y += ((tz - tilt.y) * 90 - tiltVel.y * 12) * dt
      tilt.x += tiltVel.x * dt
      tilt.y += tiltVel.y * dt
      globe.position.copy(gPos)
      globe.rotation.set(tilt.y, 0, tilt.x)
      globe.updateMatrixWorld()
      deskU.uGlobe.value.copy(gPos)
      // Lifted off the wood its shadow opens up to the light of the room.
      lamp.shadow.intensity = 1 - 0.5 * Math.min(1, gPos.y / 0.5)

      // What the water feels: the change in the globe's velocity, in its frame.
      tmp.subVectors(gVel, gPrevVel).multiplyScalar(vigour)
      qInv.copy(globe.quaternion).invert()
      tmp.applyQuaternion(qInv)
      const dv = [tmp.x, tmp.y, tmp.z]
      const down = tmp.set(0, -1, 0).applyQuaternion(qInv)
      snow.step(dt, t, dv, down.x, down.y, down.z)

      // Flakes: tiny plates tumbling as they fall, lying flat once settled.
      for (let i = 0; i < snow.n; i++) {
        const o = i * 3
        pos3.set(snow.p[o], snow.p[o + 1], snow.p[o + 2])
        if (snow.rest[i]) q.setFromAxisAngle(axis.set(1, 0, 0), -Math.PI / 2 + (snow.axis[o] - 0.5) * 0.4)
        else q.setFromAxisAngle(axis.set(snow.axis[o], snow.axis[o + 1], snow.axis[o + 2]), snow.ang[i])
        const glit = i >= NFLAKE
        const s = glit ? 0.0036 + (i % 5) * 0.0004 : 0.0030 + 0.0092 * (((i * 7) % 61) / 61) ** 3.6
        sc.set(s, s, s)
        m4.compose(pos3, q, sc)
        if (glit) glitter.setMatrixAt(i - NFLAKE, m4)
        else flakes.setMatrixAt(i, m4)
      }
      flakes.instanceMatrix.needsUpdate = true
      glitter.instanceMatrix.needsUpdate = true

      tmp.set(0, C_Y, 0).applyMatrix4(globe.matrixWorld)
      finalMat.uniforms.uFocus.value = camera.position.distanceTo(tmp)
      outMat.uniforms.uBall.value.copy(tmp)
      finalMat.uniforms.uAperture.value = 100 * (hdr.height / 900) * blur

      flameTime.value = t
      candleLight.intensity = 5 + 0.23 * Math.sin(t * 2.3) + 0.14 * Math.sin(t * 5.1)
      renderer.setRenderTarget(street)
      renderer.render(streetScene, streetCam)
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
      finalMat.uniforms.uFade.value = THREE.MathUtils.smoothstep(shown, 0.02, 0.7)
      finalMat.uniforms.uTime.value = t
      pass(finalMat, out.target)
      out.draw()
    },
    dispose() {
      for (const l of labels) void l.then((x) => x.dispose())
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
        else mat?.dispose()
      })
      for (const tex of [wood.map, wood.rough, plaster, linen, frost, pages, winTex, env, waxGlow]) tex.dispose()
      pmrem.dispose()
      streetCard.geometry.dispose()
      for (const rt of [hdr, bloomA, bloomB, street]) rt.dispose()
      for (const mm of [brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      out.dispose()
      renderer.dispose()
    },
  }
}
