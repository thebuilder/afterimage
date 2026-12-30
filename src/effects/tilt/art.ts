import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { pen } from "../three/ahead"
import { ARCH, BUMPERS, CHERRIES, FIELD, FLIP, INLANE, LANES, layout, LETTERS, LOLLIES, RAMP, SLINGS, type Vec } from "./table"

/** What the printed maps cover, in centimetres of table. */
export const MAP = { x0: -27, x1: 31, y0: -5, y1: 109 } as const
const W = 1536
const K = W / (MAP.x1 - MAP.x0)
const H = Math.round((MAP.y1 - MAP.y0) * K)

/** The inks: a screen printer's set of nine, and nothing in between. */
export const INK = {
  pink: "#f58aa2",
  rose: "#ee6f8e",
  blush: "#fbc3c6",
  cream: "#fff1d6",
  red: "#d9242f",
  wine: "#4a1026",
  sun: "#ffc22e",
  orange: "#f57f21",
  leaf: "#1f8a55",
  lime: "#9ccb3b",
  mint: "#bfe5cf",
} as const

type Pen = CanvasRenderingContext2D
const TAU = Math.PI * 2

/** Lamps under the wood. The order is their number. */
export interface Insert {
  x: number
  y: number
  r: number
  shape: "round" | "arrow" | "drop"
  turn: number
  ink: string
  mark?: string
}
export const INSERTS: Insert[] = [
  // T, I, L, T
  ...LETTERS.map((l, i) => ({ x: l.x, y: l.y - 4.6, r: 1.55, shape: "round" as const, turn: 0, ink: INK.sun, mark: "TILT"[i] })),
  // One for each lolly, pointing at it.
  ...LOLLIES.map((l) => ({ x: l.x + 4.4, y: l.y - 0.4, r: 1.25, shape: "arrow" as const, turn: Math.PI / 2, ink: INK.orange })),
  // Up the ramp.
  ...[0, 1, 2].map((i) => ({ x: 15.3 - i * 0.35, y: 34.0 + i * 4.4, r: 1.35, shape: "arrow" as const, turn: 0.06, ink: INK.lime })),
  // Pips round the melon, counting up.
  ...Array.from({ length: 9 }, (_, i) => {
    const a = Math.PI * (1.0 - (i + 0.5) / 9)
    return { x: Math.cos(a) * 10.35, y: 39.6 + Math.sin(a) * 10.35, r: 0.85, shape: "round" as const, turn: 0, ink: i % 3 === 2 ? INK.red : INK.sun }
  }),
  // In front of the flippers, and in the lanes beside them.
  { x: 0, y: 14.0, r: 1.7, shape: "round", turn: 0, ink: INK.red },
  { x: -18.9, y: 28, r: 1.05, shape: "drop", turn: 0, ink: INK.lime },
  { x: 18.9, y: 28, r: 1.05, shape: "drop", turn: 0, ink: INK.lime },
  { x: -23.1, y: 28, r: 1.05, shape: "drop", turn: 0, ink: INK.red },
  { x: 23.1, y: 28, r: 1.05, shape: "drop", turn: 0, ink: INK.red },
  ...CHERRIES.map((c) => ({ x: c.x - 3.3, y: c.y - 0.7, r: 0.9, shape: "arrow" as const, turn: -1.3, ink: INK.red })),
]

/** A sheet to print on, drawn in centimetres with y up the table. */
function sheet(w: number, h: number, scale: number, x0: number, y1: number) {
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  const c = pen(canvas)
  c.setTransform(scale, 0, 0, -scale, -x0 * scale, y1 * scale)
  c.lineJoin = c.lineCap = "round"
  return c
}

const disc = (c: Pen, x: number, y: number, r: number, ink: string) => {
  c.fillStyle = ink
  c.beginPath()
  c.arc(x, y, r, 0, TAU)
  c.fill()
}
const ring = (c: Pen, x: number, y: number, r: number, w: number, ink: string) => {
  c.strokeStyle = ink
  c.lineWidth = w
  c.beginPath()
  c.arc(x, y, r, 0, TAU)
  c.stroke()
}
const at = (c: Pen, x: number, y: number, turn: number, size: number, draw: () => void) => {
  c.save()
  c.translate(x, y)
  c.rotate(turn)
  c.scale(size, size)
  draw()
  c.restore()
}
/** Filled in one ink, then drawn round in wine, the way the key plate goes on last. */
const inked = (c: Pen, ink: string, line = 0.09) => {
  c.fillStyle = ink
  c.fill()
  if (line) {
    c.strokeStyle = INK.wine
    c.lineWidth = line
    c.stroke()
  }
}

function leaf(c: Pen, x: number, y: number, turn: number, size: number, ink: string = INK.leaf) {
  at(c, x, y, turn, size, () => {
    c.beginPath()
    c.moveTo(0, 0)
    c.bezierCurveTo(0.5, 0.75, 1.5, 0.7, 2.2, 0)
    c.bezierCurveTo(1.5, -0.55, 0.6, -0.55, 0, 0)
    inked(c, ink, 0.08)
    c.strokeStyle = INK.lime
    c.lineWidth = 0.06
    c.beginPath()
    c.moveTo(0.2, 0.0)
    c.quadraticCurveTo(1.1, 0.12, 1.9, 0.02)
    for (let i = 0; i < 4; i++) {
      c.moveTo(0.5 + i * 0.33, 0.05)
      c.lineTo(0.75 + i * 0.33, 0.30 - i * 0.03)
      c.moveTo(0.5 + i * 0.33, 0.05)
      c.lineTo(0.75 + i * 0.33, -0.22 + i * 0.03)
    }
    c.stroke()
  })
}

/** Half tone: the printer's way of getting a shadow out of one ink. */
function dots(c: Pen, ink: string, box: readonly [number, number, number, number], step: number, size: (x: number, y: number) => number) {
  c.fillStyle = ink
  c.beginPath()
  for (let j = 0, y = box[1]; y < box[3]; y += step * 0.866, j++)
    for (let x = box[0] + (j % 2) * step * 0.5; x < box[2]; x += step) {
      const r = size(x, y) * step * 0.62
      if (r > 0.03 * step) {
        c.moveTo(x + r, y)
        c.arc(x, y, r, 0, TAU)
      }
    }
  c.fill()
}

export function citrus(c: Pen, x: number, y: number, r: number, turn: number, rind: string, flesh: string, light: string) {
  at(c, x, y, turn, r, () => {
    disc(c, 0, 0, 1, rind)
    disc(c, 0, 0, 0.9, INK.cream)
    for (let i = 0; i < 9; i++) {
      c.save()
      c.rotate((i / 9) * TAU)
      c.beginPath()
      c.moveTo(0.1, 0)
      c.lineTo(0.72, -0.235)
      c.quadraticCurveTo(0.80, -0.255, 0.825, -0.17)
      c.quadraticCurveTo(0.862, 0, 0.825, 0.17)
      c.quadraticCurveTo(0.80, 0.255, 0.72, 0.235)
      c.closePath()
      c.fillStyle = flesh
      c.fill()
      c.clip()
      // Juice sacs, all running to the middle.
      c.fillStyle = light
      for (let k = 0; k < 11; k++) {
        const a = Math.sin(k * 12.9 + i * 4.1) * 0.24, d = 0.34 + 0.42 * Math.abs(Math.sin(k * 7.7 + i * 2.3))
        c.save()
        c.rotate(a)
        c.beginPath()
        c.ellipse(d, 0, 0.085, 0.016, 0, 0, TAU)
        c.fill()
        c.restore()
      }
      c.restore()
    }
    ring(c, 0, 0, 1, 0.03, INK.wine)
  })
}

function cherries(c: Pen, x: number, y: number, size: number, turn = 0) {
  at(c, x, y, turn, size, () => {
    c.strokeStyle = INK.wine
    c.lineWidth = 0.16
    c.beginPath()
    c.moveTo(-0.95, 0.5)
    c.quadraticCurveTo(-0.7, 2.0, 0.5, 2.9)
    c.quadraticCurveTo(0.75, 1.9, 1.05, 0.2)
    c.stroke()
    leaf(c, 0.5, 2.85, 0.15, 0.95)
    for (const [cx, cy] of [[-1.0, -0.2], [1.05, -0.5]]) {
      disc(c, cx, cy, 1.05, INK.red)
      c.save()
      c.beginPath()
      c.arc(cx, cy, 1.05, 0, TAU)
      c.clip()
      dots(c, INK.wine, [cx - 1.2, cy - 1.2, cx + 1.2, cy + 1.2], 0.17, (px, py) => Math.max(0, 0.75 * (0.25 - (px - cx) * -0.35 - (py - cy) * 0.8)))
      c.restore()
      ring(c, cx, cy, 1.05, 0.11, INK.wine)
      c.strokeStyle = INK.cream
      c.lineWidth = 0.17
      c.beginPath()
      c.arc(cx, cy, 0.70, 1.9, 2.9)
      c.stroke()
    }
  })
}

function lemon(c: Pen, x: number, y: number, size: number, turn: number) {
  at(c, x, y, turn, size, () => {
    const body = () => {
      c.beginPath()
      c.moveTo(-2.1, 0)
      c.bezierCurveTo(-1.7, 0.35, -1.4, 1.25, 0, 1.25)
      c.bezierCurveTo(1.3, 1.25, 1.6, 0.4, 2.2, 0.12)
      c.bezierCurveTo(2.4, 0, 2.3, -0.2, 2.1, -0.2)
      c.bezierCurveTo(1.6, -0.6, 1.2, -1.25, 0, -1.25)
      c.bezierCurveTo(-1.4, -1.25, -1.7, -0.35, -2.1, 0)
      c.closePath()
    }
    body()
    inked(c, INK.sun, 0)
    c.save()
    body()
    c.clip()
    dots(c, INK.orange, [-2.4, -1.4, 2.4, 1.4], 0.19, (_, py) => Math.max(0, 0.55 * (-py - 0.05)))
    c.restore()
    body()
    c.strokeStyle = INK.wine
    c.lineWidth = 0.1
    c.stroke()
    c.strokeStyle = INK.cream
    c.lineWidth = 0.15
    c.beginPath()
    c.ellipse(0, 0, 1.35, 0.85, 0, 1.9, 2.7)
    c.stroke()
  })
}

function melon(c: Pen, x: number, y: number, r: number) {
  at(c, x, y, 0, r, () => {
    const half = (q: number, ink: string) => {
      c.beginPath()
      c.arc(0, 0, q, Math.PI, TAU)
      c.closePath()
      c.fillStyle = ink
      c.fill()
    }
    half(1, INK.leaf)
    // Dark stripes in the rind.
    c.strokeStyle = "#0f5a3a"
    c.lineWidth = 0.035
    for (let i = 0; i < 25; i++) {
      const a = Math.PI + (i + 0.5) * (Math.PI / 25)
      c.beginPath()
      c.moveTo(Math.cos(a) * 0.93, Math.sin(a) * 0.93)
      c.lineTo(Math.cos(a + 0.02) * 0.995, Math.sin(a + 0.02) * 0.995)
      c.stroke()
    }
    half(0.92, INK.lime)
    half(0.89, INK.cream)
    half(0.84, INK.red)
    c.save()
    c.beginPath()
    c.arc(0, 0, 0.84, Math.PI, TAU)
    c.clip()
    dots(c, "#f2555c", [-0.9, -0.9, 0.9, 0], 0.035, (px, py) => Math.max(0, 0.95 - Math.hypot(px, py) * 1.25))
    c.restore()
    c.fillStyle = INK.wine
    for (const [q, n] of [[0.62, 9], [0.38, 5]] as const)
      for (let i = 0; i < n; i++) {
        const a = Math.PI + ((i + 0.5) / n) * Math.PI
        c.save()
        c.translate(Math.cos(a) * q, Math.sin(a) * q)
        c.rotate(a)
        c.beginPath()
        c.ellipse(0, 0, 0.040, 0.021, 0, 0, TAU)
        c.fill()
        c.restore()
      }
    c.strokeStyle = INK.wine
    c.lineWidth = 0.016
    c.beginPath()
    c.arc(0, 0, 1, Math.PI, TAU)
    c.closePath()
    c.stroke()
  })
}

/** Fat slab letters, cut by hand: whatever font a machine has would not do. Unit height, returns the width. */
export function letter(c: Pen, ch: string) {
  const box = (x: number, y: number, w: number, h: number) => c.rect(x, y, w, h)
  c.beginPath()
  if (ch === "T") {
    c.moveTo(0, 1)
    for (const [x, y] of [[0.86, 1], [0.86, 0.62], [0.74, 0.62], [0.70, 0.76], [0.59, 0.76], [0.59, 0.16], [0.70, 0.13], [0.70, 0], [0.16, 0], [0.16, 0.13], [0.27, 0.16], [0.27, 0.76], [0.16, 0.76], [0.12, 0.62], [0, 0.62]]) c.lineTo(x, y)
    c.closePath()
    return 0.86
  }
  if (ch === "I") {
    c.moveTo(0, 1)
    for (const [x, y] of [[0.56, 1], [0.56, 0.87], [0.44, 0.84], [0.44, 0.16], [0.56, 0.13], [0.56, 0], [0, 0], [0, 0.13], [0.12, 0.16], [0.12, 0.84], [0, 0.87]]) c.lineTo(x, y)
    c.closePath()
    return 0.56
  }
  if (ch === "L") {
    c.moveTo(0, 1)
    for (const [x, y] of [[0.56, 1], [0.56, 0.87], [0.44, 0.84], [0.44, 0.22], [0.60, 0.22], [0.64, 0.42], [0.76, 0.42], [0.76, 0], [0, 0], [0, 0.13], [0.12, 0.16], [0.12, 0.84], [0, 0.87]]) c.lineTo(x, y)
    c.closePath()
    return 0.76
  }
  box(0, 0, 0.5, 1)
  return 0.5
}
/** A word in those, in the middle of (x, y), each a little out of line. */
function word(c: Pen, text: string, x: number, y: number, h: number, ink: string, under: string, line: number) {
  const wide = { T: 0.86, I: 0.56, L: 0.76 } as Record<string, number>, gap = 0.07
  let all = -gap
  for (const ch of text) all += wide[ch] + gap
  for (const pass of [0, 1, 2]) {
    let q = -all / 2
    ;[...text].forEach((ch, i) => {
      at(c, x, y, 0, h, () => {
        c.translate(q, -0.5 + (i % 2 ? 0.05 : -0.05))
        c.rotate((i % 2 ? 1 : -1) * 0.035)
        if (pass === 0) c.translate(0.07, -0.08)
        letter(c, ch)
        c.fillStyle = pass === 2 ? ink : under
        if (pass < 2) {
          c.strokeStyle = under
          c.lineWidth = line
          c.stroke()
        }
        c.fill()
      })
      q += wide[ch] + gap
    })
  }
}

function insertPath(c: Pen, i: Insert, grow = 1) {
  c.save()
  c.translate(i.x, i.y)
  c.rotate(i.turn)
  const r = i.r * grow
  c.beginPath()
  if (i.shape === "round") c.arc(0, 0, r, 0, TAU)
  else if (i.shape === "arrow") {
    c.moveTo(0, r * 1.25)
    c.lineTo(r * 1.0, -r * 0.75)
    c.quadraticCurveTo(0, -r * 0.35, -r * 1.0, -r * 0.75)
    c.closePath()
  } else {
    c.moveTo(0, r * 1.7)
    c.bezierCurveTo(r * 0.5, r * 0.8, r, r * 0.4, r, -r * 0.25)
    c.arc(0, -r * 0.25, r, 0, Math.PI, true)
    c.bezierCurveTo(-r, r * 0.4, -r * 0.5, r * 0.8, 0, r * 1.7)
  }
  c.restore()
}

const finish = (c: Pen, colour: boolean) => {
  const t = new THREE.CanvasTexture(c.canvas)
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.anisotropy = 8
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
  return t
}

/** The wood itself, as it left the screen printer. */
export async function paintField() {
  const c = sheet(W, H, K, MAP.x0, MAP.y1)
  c.fillStyle = INK.pink
  c.fillRect(MAP.x0, MAP.y0, MAP.x1 - MAP.x0, MAP.y1 - MAP.y0)
  // Rays from behind the melon.
  c.fillStyle = INK.rose
  const [ox, oy] = [0, 39.6]
  for (let i = 0; i < 18; i++) {
    const a = ((i + 0.25) / 18) * TAU
    c.beginPath()
    c.moveTo(ox, oy)
    c.lineTo(ox + Math.cos(a) * 90, oy + Math.sin(a) * 90)
    c.lineTo(ox + Math.cos(a + TAU / 36) * 90, oy + Math.sin(a + TAU / 36) * 90)
    c.fill()
  }
  await breathe()
  dots(c, INK.blush, [-27, 20, 27, 62], 0.95, (x, y) => Math.max(0, 0.95 - Math.hypot(x, (y - 39.6) * 1.05) / 24))
  await breathe()
  // A cream band that sweeps up from the flippers, round the bumpers and out at the arch.
  const sweep = (w: number, ink: string) => {
    c.strokeStyle = ink
    c.lineWidth = w
    c.beginPath()
    c.moveTo(-26, 47)
    c.bezierCurveTo(-12, 50, -20, 62, -17, 74)
    c.bezierCurveTo(-13, 90, 14, 92, 17.5, 76)
    c.bezierCurveTo(20, 64, 9, 52, 26, 36)
    c.stroke()
  }
  sweep(6.4, INK.wine)
  sweep(6.1, INK.red)
  sweep(4.2, INK.wine)
  sweep(3.9, INK.cream)
  sweep(1.9, INK.wine)
  sweep(1.6, INK.sun)
  await breathe()
  // The pool of mint the bumpers stand in.
  c.beginPath()
  c.moveTo(-15.5, 74)
  c.bezierCurveTo(-13, 86, 12.5, 88.5, 15.2, 76)
  c.bezierCurveTo(17, 66, 7, 52.5, -0.5, 52.5)
  c.bezierCurveTo(-8.5, 52.5, -18, 63, -15.5, 74)
  inked(c, INK.mint, 0.22)
  c.save()
  c.clip()
  dots(c, "#8fd0b0", [-18, 50, 18, 90], 1.15, (x, y) => 0.25 + 0.5 * Math.max(0, 1 - Math.hypot(x, y - 68) / 20))
  c.restore()
  const looks = [[INK.orange, INK.red], [INK.lime, INK.leaf], [INK.sun, INK.orange]]
  BUMPERS.forEach((b, i) => {
    // A splash round each, cut like a star.
    c.beginPath()
    for (let k = 0; k <= 40; k++) {
      const a = (k / 40) * TAU, r = k % 2 ? 5.6 : 7.4 + 0.5 * Math.sin(k * 5.1)
      c[k ? "lineTo" : "moveTo"](b.x + Math.cos(a) * r, b.y + Math.sin(a) * r)
    }
    c.closePath()
    inked(c, looks[i][0], 0.2)
    ring(c, b.x, b.y, 4.9, 0.7, INK.cream)
    ring(c, b.x, b.y, 4.9, 0.12, looks[i][1])
  })
  await breathe()

  // The melon, big and in the middle.
  c.save()
  c.translate(0, 39.6)
  c.scale(0.88, 0.88)
  c.translate(0, -39.6)
  disc(c, 0, 39.6, 14.6, INK.wine)
  disc(c, 0, 39.6, 14.4, INK.cream)
  disc(c, 0, 39.6, 13.5, INK.red)
  disc(c, 0, 39.6, 13.3, INK.sun)
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU
    c.fillStyle = i % 2 ? INK.orange : INK.sun
    c.beginPath()
    c.moveTo(0, 39.6)
    c.arc(0, 39.6, 13.2, a, a + TAU / 48)
    c.fill()
  }
  disc(c, 0, 39.6, 9.9, INK.wine)
  disc(c, 0, 39.6, 9.7, INK.mint)
  dots(c, INK.cream, [-10, 30, 10, 50], 0.8, (x, y) => (Math.hypot(x, y - 39.6) < 9.1 ? 0.35 + 0.05 * (y - 36) : 0))
  melon(c, 0, 42.6, 9.4)
  leaf(c, -0.4, 42.7, 2.45, 2.0)
  leaf(c, 0.5, 42.7, 0.65, 2.2)
  leaf(c, 0.0, 42.7, 1.55, 1.9, INK.lime)
  c.restore()
  await breathe()

  // Fruit, let fall where there is room for it.
  lemon(c, -13.5, 55.5, 1.45, 0.5)
  leaf(c, -10.9, 57.0, 0.9, 1.5)
  cherries(c, 13.8, 28.6, 0.95, -0.2)
  cherries(c, -7.2, 98.2, 1.25, 0.25)
  lemon(c, 5.8, 98.8, 1.5, -0.45)
  leaf(c, 3.0, 99.6, 2.5, 1.5)
  citrus(c, -15.8, 92.0, 3.2, 0.3, INK.orange, INK.orange, INK.sun)
  leaf(c, -13.2, 94.0, 0.6, 1.6)
  citrus(c, 17.8, 90.0, 3.0, 0.1, INK.leaf, INK.lime, INK.cream)
  leaf(c, 15.8, 92.4, 1.9, 1.5)
  citrus(c, -10.8, 27.2, 2.3, 0.9, INK.sun, INK.sun, INK.cream)
  citrus(c, 8.7, 54.4, 1.9, 0.9, INK.red, "#f2555c", INK.blush)
  // Between the flippers: a fan of candy stripes.
  for (let i = 0; i < 14; i++) {
    const a = Math.PI * (0.25 + (i / 14) * 0.5), b = a + (Math.PI * 0.5) / 14
    c.beginPath()
    c.arc(0, 8, 20.5, a, b)
    c.arc(0, 8, 9.5, b, a, true)
    c.closePath()
    c.fillStyle = i % 2 ? INK.cream : INK.red
    c.fill()
  }
  for (const r of [20.5, 9.5]) {
    c.strokeStyle = INK.wine
    c.lineWidth = 0.22
    c.beginPath()
    c.arc(0, 8, r, Math.PI * 0.25, Math.PI * 0.75)
    c.stroke()
  }
  word(c, "TILT", 0, 22.6, 4.6, INK.cream, INK.wine, 0.12)
  await breathe()

  // The lanes down the sides.
  for (const s of [-1, 1]) {
    c.fillStyle = INK.red
    c.fillRect(s < 0 ? -25 : INLANE.x, 5, 4, 28)
    c.fillStyle = INK.sun
    c.fillRect(s < 0 ? -INLANE.x : 17.0, 20, 4, 13)
    for (let k = 0; k < 6; k++) {
      c.fillStyle = INK.cream
      c.beginPath()
      const x = s * 23, y = 8 + k * 3.2
      c.moveTo(x - 1.2, y)
      c.lineTo(x, y - 1.1)
      c.lineTo(x + 1.2, y)
      c.lineTo(x + 1.2, y + 0.9)
      c.lineTo(x, y - 0.2)
      c.lineTo(x - 1.2, y + 0.9)
      c.fill()
    }
  }
  // The plunger lane is bare maple, varnished.
  c.fillStyle = "#d9a35e"
  c.fillRect(FIELD.right, -5, 6, 90)
  for (let i = 0; i < 90; i++) {
    c.strokeStyle = `rgba(140,82,36,${0.10 + 0.2 * Math.abs(Math.sin(i * 7.3))})`
    c.lineWidth = 0.03 + 0.06 * Math.abs(Math.sin(i * 3.1))
    const x = 25 + (i / 90) * 5.4
    c.beginPath()
    c.moveTo(x, -5)
    c.bezierCurveTo(x + 0.3 * Math.sin(i), 20, x - 0.3 * Math.sin(i * 2), 50, x + 0.1, 85)
    c.stroke()
  }
  for (let k = 0; k < 9; k++) {
    c.fillStyle = k % 2 ? INK.cream : INK.red
    c.fillRect(26.2, 24 + k * 1.1, 2.4, 0.8)
  }

  // The drain: a dark slot in front of the apron.
  c.strokeStyle = INK.wine
  c.lineWidth = 1.5
  c.beginPath()
  ;[[-25, 15.6], [-22.4, 15.6], [-8.7, 5.0], [8.7, 5.0], [22.4, 15.6], [25, 15.6]].forEach(([x, y], k) => c[k ? "lineTo" : "moveTo"](x, y))
  c.stroke()
  // Every lamp has a printed collar, and its letter if it has one.
  for (const i of INSERTS) {
    insertPath(c, i, 1.34)
    c.fillStyle = INK.wine
    c.fill()
    insertPath(c, i, 1.22)
    c.fillStyle = INK.cream
    c.fill()
    insertPath(c, i)
    inked(c, i.ink, 0.1)
    // Moulded underneath into rays, and sunk a little: lit at the far lip, shaded at the near one.
    c.save()
    insertPath(c, i)
    c.clip()
    c.lineWidth = i.r * 0.05
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * TAU
      c.strokeStyle = k % 2 ? "rgba(255,255,255,0.30)" : "rgba(90,10,30,0.20)"
      c.beginPath()
      c.moveTo(i.x + Math.cos(a) * i.r * 0.35, i.y + Math.sin(a) * i.r * 0.35)
      c.lineTo(i.x + Math.cos(a) * i.r * 1.8, i.y + Math.sin(a) * i.r * 1.8)
      c.stroke()
    }
    disc(c, i.x, i.y, i.r * 0.36, "rgba(255,255,255,0.34)")
    c.lineWidth = i.r * 0.34
    c.strokeStyle = "rgba(70,8,24,0.38)"
    c.translate(-i.r * 0.10, i.r * 0.13)
    insertPath(c, i, 1.1)
    c.stroke()
    c.restore()
    if (i.mark)
      at(c, i.x, i.y, 0, i.r * 1.15, () => {
        c.translate(i.mark === "T" ? -0.43 : i.mark === "L" ? -0.36 : -0.28, -0.5)
        letter(c, i.mark!)
        c.fillStyle = INK.wine
        c.fill()
      })
  }
  return finish(c, true)
}

/** For the wood: which lamp is where (r: how much, b: its number), and what stands too close for the sky to get in (g). */
export async function paintMask(shapes: readonly { at: readonly Vec[]; high: number }[]) {
  const w = 768, k = w / (MAP.x1 - MAP.x0), h = Math.round((MAP.y1 - MAP.y0) * k)
  const c = sheet(w, h, k, MAP.x0, MAP.y1)
  c.fillStyle = "rgb(0,255,0)"
  c.fillRect(MAP.x0, MAP.y0, 60, 120)
  c.globalCompositeOperation = "multiply"
  const pool = (x: number, y: number, r: number, much: number) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r), v = Math.round(255 * (1 - much))
    g.addColorStop(0, `rgb(255,${v},255)`)
    g.addColorStop(0.45, `rgb(255,${Math.round(255 * (1 - much * 0.62))},255)`)
    g.addColorStop(1, "rgb(255,255,255)")
    c.fillStyle = g
    c.fillRect(x - r, y - r, r * 2, r * 2)
  }
  const { walls, posts } = layout()
  for (const p of posts) pool(p.at[0], p.at[1], p.r * 1.35 + 1.5, 0.72)
  for (const b of BUMPERS) pool(b.x, b.y, 7.2, 0.8)
  for (const s of [-1, 1]) pool(s * FLIP.x, FLIP.y, 4.2, 0.75)
  // Along walls and under plastics: the same shape, drawn wider and fainter.
  for (const q of walls)
    for (const [wide, v] of [[2.8, 225], [1.8, 215], [1.0, 190]]) {
      c.strokeStyle = `rgb(255,${v},255)`
      c.lineWidth = wide
      c.beginPath()
      c.moveTo(q.a[0], q.a[1])
      c.lineTo(q.b[0], q.b[1])
      c.stroke()
    }
  await breathe()
  for (const s of shapes)
    for (let i = 0; i < 5; i++) {
      c.strokeStyle = c.fillStyle = `rgb(255,${212 + i * 4},255)`
      c.lineWidth = 0.3 + i * s.high * 0.42
      c.beginPath()
      s.at.forEach((p, j) => c[j ? "lineTo" : "moveTo"](p[0], p[1]))
      c.closePath()
      if (i === 0) c.fill()
      c.stroke()
    }
  c.globalCompositeOperation = "lighter"
  INSERTS.forEach((i, n) => {
    insertPath(c, i, 1.6)
    c.fillStyle = `rgb(0,0,${(n + 1) * 6})`
    c.fill()
    insertPath(c, i, 0.97)
    c.fillStyle = "rgb(255,0,0)"
    c.fill()
  })
  return finish(c, false)
}

/** The printed plastics, seen from above and laid out where they stand. */
export async function paintPlastics(shapes: readonly { at: readonly Vec[]; look: string }[]) {
  const c = sheet(W, H, K, MAP.x0, MAP.y1)
  for (const s of shapes) {
    const outline = () => {
      c.beginPath()
      s.at.forEach((p, j) => c[j ? "lineTo" : "moveTo"](p[0], p[1]))
      c.closePath()
    }
    const mx = s.at.reduce((a, p) => a + p[0], 0) / s.at.length, my = s.at.reduce((a, p) => a + p[1], 0) / s.at.length
    c.save()
    outline()
    c.lineWidth = 0.8
    c.strokeStyle = c.fillStyle = s.look === "apron" ? INK.cream : INK.red
    c.fill()
    c.stroke()
    outline()
    c.clip()
    if (s.look === "sling0" || s.look === "sling1") {
      const d = s.look === "sling0" ? 1 : -1
      c.fillStyle = INK.sun
      c.fillRect(mx - 9, my - 12, 18, 24)
      for (let i = 0; i < 12; i++) {
        c.fillStyle = i % 2 ? INK.orange : INK.sun
        c.beginPath()
        c.moveTo(mx - d * 3.2, my - 2)
        c.arc(mx - d * 3.2, my - 2, 16, (i / 12) * TAU, ((i + 1) / 12) * TAU)
        c.fill()
      }
      cherries(c, mx - d * 0.55, my - 1.6, 1.15, d * 0.12)
    } else if (s.look === "bank") {
      c.fillStyle = INK.leaf
      c.fillRect(mx - 12, my - 20, 24, 40)
      for (let i = 0; i < 9; i++) leaf(c, -25.5 + (i % 2) * 1.2, 39.5 + i * 3.1, 0.5 - (i % 3) * 0.5, 1.5, i % 2 ? INK.lime : INK.leaf)
      lemon(c, -23.6, 63.0, 0.85, 1.3)
    } else if (s.look === "pocket") {
      c.fillStyle = INK.mint
      c.fillRect(mx - 12, my - 20, 24, 40)
      dots(c, INK.leaf, [16, 48, 26, 80], 0.8, (_, y) => 0.55 - (y - 52) / 50)
      citrus(c, 23.2, 63.6, 2.7, 0.2, INK.orange, INK.orange, INK.sun)
      leaf(c, 23.0, 67.0, 1.3, 1.5)
      citrus(c, 24.0, 71.6, 1.7, 0.6, INK.red, "#f2555c", INK.blush)
    } else if (s.look === "corner0" || s.look === "corner1") {
      const l = s.look === "corner0"
      c.fillStyle = l ? INK.leaf : INK.sun
      c.fillRect(mx - 20, my - 20, 40, 40)
      const [ax, ay] = l ? [-25, 107.5] : [30, 107.5]
      for (let i = 0; i < 14; i++) {
        c.fillStyle = i % 2 ? (l ? INK.lime : INK.orange) : l ? INK.leaf : INK.sun
        c.beginPath()
        c.moveTo(ax, ay)
        c.arc(ax, ay, 40, (i / 14) * TAU, ((i + 0.5) / 14) * TAU + 0.22)
        c.fill()
      }
      if (l) {
        citrus(c, -21.2, 102.6, 4.6, 0.4, INK.orange, INK.orange, INK.sun)
        cherries(c, -13.4, 105.6, 0.75, -0.3)
      } else {
        citrus(c, 25.4, 102.8, 4.6, 0.2, INK.leaf, INK.lime, INK.cream)
        cherries(c, 17.6, 105.6, 0.75, 0.3)
      }
    } else if (s.look === "apron") {
      c.fillStyle = INK.cream
      c.fillRect(-26, -6, 56, 24)
      for (let i = -14; i < 16; i++) {
        c.fillStyle = INK.red
        c.beginPath()
        c.moveTo(i * 4, -6)
        c.lineTo(i * 4 + 2, -6)
        c.lineTo(i * 4 + 14, 18)
        c.lineTo(i * 4 + 12, 18)
        c.fill()
      }
      // The two cards.
      for (const x of [-17, 17]) {
        c.save()
        c.translate(x, 3.6)
        c.scale(0.82, 0.82)
        c.fillStyle = INK.wine
        c.fillRect(-6.3, -4.0, 12.6, 8.0)
        c.fillStyle = "#fbf6ea"
        c.fillRect(-6.0, -3.7, 12.0, 7.4)
        c.fillStyle = INK.red
        c.fillRect(-6.0, 2.1, 12.0, 1.6)
        const say = (text: string, tx: number, ty: number, size: number, ink: string, align: CanvasTextAlign = "left") => {
          c.save()
          c.translate(tx, ty)
          c.scale(size / 40, -size / 40)
          c.font = "700 40px 'Trebuchet MS', 'Gill Sans', 'Avenir Next', Verdana, sans-serif"
          c.textAlign = align
          c.fillStyle = ink
          c.fillText(text, 0, 0)
          c.restore()
        }
        if (x < 0) {
          say("HOW TO PLAY", 0, 2.5, 1.15, "#fbf6ea", "center")
          ;["Left side: left flipper", "Right side: right flipper", "Hold, let go: shoot", "Shove it, not too hard"].forEach((t, k) => say(t, -5.4, 0.85 - k * 1.25, 0.9, INK.wine))
        } else {
          say("FRUIT PAYS", 0, 2.5, 1.15, "#fbf6ea", "center")
          ;[["Citrus", "100"], ["Ice lolly", "300"], ["Wire ride", "1000"], ["T, I, L and T", "5000"]].forEach(([t, n], k) => {
            say(t, -5.4, 0.85 - k * 1.25, 0.9, INK.wine)
            say(n, 5.4, 0.85 - k * 1.25, 0.9, INK.wine, "right")
          })
        }
        c.restore()
      }
      citrus(c, 0, 0.6, 3.0, 0.1, INK.sun, INK.sun, INK.cream)
    } else {
      c.fillStyle = INK.cream
      c.fillRect(mx - 9, my - 9, 18, 18)
      dots(c, INK.red, [mx - 5, my - 5, mx + 5, my + 5], 0.9, () => 0.6)
    }
    c.restore()
    outline()
    c.strokeStyle = INK.cream
    c.lineWidth = 0.55
    c.stroke()
    outline()
    c.strokeStyle = INK.wine
    c.lineWidth = 0.14
    c.stroke()
    await breathe()
  }
  return finish(c, true)
}

/** Three slices for the bumpers, four lollies and a panel for the sides, on one sheet of eight. */
export async function paintCaps() {
  const c = sheet(2048, 1024, 512, 0, 2)
  citrus(c, 0.5, 1.5, 0.485, 0.1, INK.orange, "#fb8a24", "#ffc56a")
  citrus(c, 1.5, 1.5, 0.485, 0.3, INK.leaf, "#8cc63a", "#d8ef8f")
  citrus(c, 2.5, 1.5, 0.485, 0.5, INK.sun, "#ffcf3a", "#fff0a8")
  await breathe()
  // Each lolly fills a quarter of a square, bitten or striped.
  const flavours = [[INK.red, INK.cream, INK.leaf], [INK.orange, INK.sun, INK.cream], [INK.lime, INK.cream, INK.leaf], [INK.rose, INK.wine, INK.cream]]
  flavours.forEach((f, i) => {
    const x = i * 0.5
    f.forEach((ink, k) => {
      c.fillStyle = ink
      c.fillRect(x, 0.66 - k * 0.26, 0.5, 0.36)
    })
    c.fillStyle = INK.cream
    c.fillRect(x, 0, 0.5, 0.14)
    c.strokeStyle = "rgba(255,255,255,0.55)"
    c.lineWidth = 0.028
    for (const q of [0.17, 0.33]) {
      c.beginPath()
      c.moveTo(x + q, 0.26)
      c.lineTo(x + q, 0.86)
      c.stroke()
    }
  })
  // The cabinet's side: cream stencil on red, a slice every so often.
  c.fillStyle = INK.red
  c.fillRect(2, 0, 2, 1)
  c.fillStyle = INK.cream
  c.fillRect(2, 0.08, 2, 0.05)
  c.fillRect(2, 0.87, 2, 0.05)
  for (let i = 0; i < 2; i++) {
    citrus(c, 2.5 + i, 0.5, 0.29, i, i ? INK.sun : INK.orange, i ? INK.sun : INK.orange, INK.cream)
    leaf(c, 2.86 + i, 0.5, 0.6, 0.09, INK.leaf)
    leaf(c, 2.14 + i, 0.5, 2.5, 0.09, INK.leaf)
  }
  return finish(c, true)
}

/** The glass at the back, lit from behind. 60 by 46 centimetres. */
export async function paintGlass() {
  const k = 1024 / 60, c = sheet(1024, 784, k, -30, 46)
  c.fillStyle = INK.rose
  c.fillRect(-30, 0, 60, 46)
  for (let i = 0; i < 28; i++) {
    c.fillStyle = [INK.red, INK.pink][i % 2]
    c.beginPath()
    c.moveTo(0, 14)
    c.arc(0, 14, 60, (i / 28) * TAU, ((i + 1) / 28) * TAU)
    c.fill()
  }
  await breathe()
  disc(c, 0, 14, 23.4, INK.wine)
  disc(c, 0, 14, 23, INK.sun)
  dots(c, INK.orange, [-24, 0, 24, 40], 1.2, (x, y) => Math.max(0, Math.hypot(x, y - 14) / 23 - 0.35) * (Math.hypot(x, y - 14) < 22.4 ? 1 : 0))
  await breathe()
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) leaf(c, s * (14 + i * 1.5), 7 + i * 1.4, s > 0 ? 0.2 + i * 0.25 : Math.PI - 0.2 - i * 0.25, 3.6, i % 2 ? INK.lime : INK.leaf)
    citrus(c, s * 21.5, 12.5, 6.6, 0.3 * s, s > 0 ? INK.leaf : INK.orange, s > 0 ? INK.lime : INK.orange, s > 0 ? INK.cream : INK.sun)
    cherries(c, s * 14.5, 11.0, 2.2, -0.15 * s)
    lemon(c, s * 25, 3.8, 2.3, 0.3 * s)
  }
  melon(c, 0, 15.8, 12.4)
  await breathe()
  word(c, "TILT", 0, 32.0, 17.5, INK.cream, INK.wine, 0.10)
  // Where the score wheels show.
  c.fillStyle = INK.wine
  c.fillRect(-14.2, 0.6, 28.4, 7.0)
  c.fillStyle = INK.cream
  c.fillRect(-13.8, 1.0, 27.6, 6.2)
  return finish(c, true)
}

/** The numbers on the score wheels, one strip, drawn as strokes. */
export function paintDigits() {
  const c = sheet(128, 1280, 128, 0, 10)
  c.fillStyle = "#f7ecd2"
  c.fillRect(0, 0, 1, 10)
  c.strokeStyle = "#241016"
  c.lineWidth = 0.13
  c.lineCap = "butt"
  const paths = [
    "M.5 .85C.2 .85 .2 .15 .5 .15C.8 .15 .8 .85 .5 .85Z",
    "M.32 .68L.54 .84L.54 .13",
    "M.25 .66C.27 .92 .76 .9 .73 .62C.7 .42 .32 .34 .26 .19L.78 .19",
    "M.25 .79L.7 .79L.46 .54C.84 .56 .8 .15 .48 .16C.34 .16 .27 .22 .23 .3",
    "M.62 .13L.62 .84L.22 .34L.82 .34",
    "M.74 .79L.33 .79L.3 .5C.5 .64 .8 .54 .77 .33C.74 .1 .34 .1 .24 .27",
    "M.68 .83C.4 .72 .24 .5 .26 .34C.3 .08 .76 .1 .75 .36C.74 .58 .4 .6 .27 .38",
    "M.22 .79L.76 .79C.6 .6 .46 .4 .44 .13",
    "M.5 .52C.2 .56 .24 .86 .5 .86C.76 .86 .8 .56 .5 .52C.16 .48 .18 .14 .5 .14C.82 .14 .84 .48 .5 .52Z",
    "M.32 .17C.6 .28 .76 .5 .74 .66C.7 .92 .24 .9 .25 .64C.26 .42 .6 .4 .73 .62",
  ]
  paths.forEach((d, i) => {
    c.save()
    c.translate(0, i)
    c.stroke(new Path2D(d.replace(/(\d|\.)L/g, "$1 L")))
    c.restore()
  })
  const t = finish(c, true)
  t.wrapT = THREE.RepeatWrapping
  return t
}

/** Outlines of the plastics and the apron, and how high they stand. */
export function plastics(): { at: Vec[]; high: number; look: string; pillars: Vec[] }[] {
  const round = (pts: readonly Vec[], r: number): Vec[] => {
    const out: Vec[] = []
    pts.forEach((p, i) => {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length]
      const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), q = Math.min(r, la * 0.45, lb * 0.45)
      const s: Vec = [p[0] + ((a[0] - p[0]) / la) * q, p[1] + ((a[1] - p[1]) / la) * q], e: Vec = [p[0] + ((b[0] - p[0]) / lb) * q, p[1] + ((b[1] - p[1]) / lb) * q]
      for (let k = 0; k <= 6; k++) {
        const t = k / 6, u = 1 - t
        out.push([u * u * s[0] + 2 * u * t * p[0] + t * t * e[0], u * u * s[1] + 2 * u * t * p[1] + t * t * e[1]])
      }
    })
    return out
  }
  const sling = (t: readonly Vec[]) => {
    const m: Vec = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3]
    return t.map((p): Vec => {
      const d = Math.hypot(p[0] - m[0], p[1] - m[1])
      return [p[0] + ((p[0] - m[0]) / d) * 1.5, p[1] + ((p[1] - m[1]) / d) * 1.5]
    })
  }
  const arc = (from: number, to: number): Vec[] => Array.from({ length: 21 }, (_, i) => {
    const a = from + ((to - from) * i) / 20
    return [ARCH.x + Math.cos(a) * (ARCH.r - 0.3), ARCH.y + Math.sin(a) * (ARCH.r - 0.3)]
  })
  return [
    ...SLINGS.map((t, i) => ({ at: round(sling(t), 1.6), high: 3.3, look: `sling${i}`, pillars: [...t] as Vec[] })),
    { at: round([[-24.9, 66.5], [-21.2, 61.2], [-24.0, 58.6], [-22.7, 43.4], [-18.0, 42.6], [-24.9, 37.2]], 1.0), high: 5.4, look: "bank", pillars: [[-22.2, 60.4], [-18.9, 42.4]] },
    { at: round([[24.7, 77.0], [18.0, 66.8], [21.9, 54.8], [22.4, 49.4], [24.75, 46.4]], 1.2), high: 4.4, look: "pocket", pillars: [[19.0, 66.3], [23.8, 73.2], [23.6, 50.2]] },
    { at: [...arc(Math.PI, Math.PI / 2 + 0.12), [-0.9, 107.6], [-24.9, 107.6]], high: 5.2, look: "corner0", pillars: [] },
    { at: [...arc(0, Math.PI / 2 - 0.12), [5.5, 107.6], [29.5, 107.6]], high: 5.2, look: "corner1", pillars: [] },
    { at: [[-24.9, -4.8], [24.9, -4.8], [24.9, 15.2], [22.5, 15.2], [8.8, 4.6], [-8.8, 4.6], [-22.5, 15.2], [-24.9, 15.2]], high: 3.4, look: "apron", pillars: [] },
  ]
}
void LANES
void RAMP
