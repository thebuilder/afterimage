import { GLOW_FRAG, GLOW_VERT, TILE_FRAG, TILE_VERT, WALL_FRAG, WALL_VERT } from "./glsl"
import { gridFor, HORIZON, inQuad, laidOver, project, REST, spaceFor, unbent, type Grid, type Point, type Space, type View } from "./space"
import { thumbUrl } from "@/lib/thumb"

/** What the wall needs to know about one picture. */
export interface WallItem {
  readonly id: string
  readonly name: string
  readonly number: string
  readonly accent: string
}

/** A tile's state. Everything eases towards where the grid wants it. */
interface Tile {
  readonly item: WallItem
  /** Position in the current results, or -1 when the search left it out. */
  slot: number
  x: number
  /** Down from the top of the grid, so a scroll never has to touch it. */
  y: number
  z: number
  show: number
  bright: number
  ring: number
  tipX: number
  tipY: number
  /** Seconds before it comes forward, on the way in. */
  wait: number
  loaded: number
  texture: WebGLTexture | null
  asked: boolean
  seen: number
}

interface Program {
  readonly program: WebGLProgram
  readonly at: (name: string) => WebGLUniformLocation | null
}

interface Mesh {
  readonly vao: WebGLVertexArrayObject
  readonly count: number
}

export interface Rect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** The picture's own frame, which each tile crops to fit. */
const PICTURE = 600 / 315
/** Tiles hold their pictures on the GPU up to this many, then the stalest go. */
const KEEP = 96
/** What stays warm between visits, so the wall is there at once next time. */
const KEEP_CLOSED = 24
/** Pictures fetched at once beyond the ones in view. */
const AHEAD = 4
/** Pictures going to the GPU per frame. */
const UPLOADS = 2
const WALL_Z = -46
const LIFT_STEPS = 16
/** Height of the caption along the bottom of a wide window, in pixels. */
const CAPTION = 112
/** Seconds between filling the screen and hanging on the wall. */
const FLIGHT = 0.75
/** How finely each surface is cut to follow the bend. */
const TILE_STEPS = [14, 6] as const
const WALL_STEPS = [48, 32] as const
/** CSS pixels per pixel of the light buffer. Light on a wall has no edges to lose. */
const LIGHT_SCALE = 5

const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt))

/** A stable number in 0..1 from an id, so a tile always hangs at its own depth. */
const hash = (s: string) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return ((h >>> 0) % 1000) / 1000
}

const rgb = (hex: string): [number, number, number] => {
  const n = Number.parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

function compile(gl: WebGL2RenderingContext, vert: string, frag: string): Program {
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) throw new Error("no shader")
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.bindAttribLocation(program, 0, "aAt")
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const logs = gl.getAttachedShaders(program)?.map((s) => gl.getShaderInfoLog(s))
    throw new Error(`archive wall: ${gl.getProgramInfoLog(program)} ${logs?.join(" ")}`)
  }
  const found = new Map<string, WebGLUniformLocation | null>()
  return {
    program,
    at: (name) => {
      if (!found.has(name)) found.set(name, gl.getUniformLocation(program, name))
      return found.get(name) ?? null
    },
  }
}

/**
 * The Archive's wall of pictures: one WebGL canvas, one draw per tile on screen
 * plus a small one for its light, and nothing at all while it is at rest.
 *
 * It knows nothing about the page. The component tells it where the scroll and
 * the pointer are and asks which tile is where.
 */
export class Wall {
  readonly canvas = document.createElement("canvas")
  space: Space = spaceFor(1, 1)
  grid: Grid = gridFor(this.space, 0)
  /** The size tiles are drawn at, which eases after the grid's. */
  private drawn = { w: 0, h: 0 }
  private readonly gl: WebGL2RenderingContext
  private readonly glow: Program
  private readonly face: Program
  private readonly back: Program
  private readonly tileMesh: Mesh
  private readonly wallMesh: Mesh
  private readonly fine: boolean
  private readonly light: readonly WebGLTexture[]
  private readonly lightBuffer: WebGLFramebuffer
  private lightSize: readonly [number, number] = [1, 1]
  private readonly type: WebGLTexture
  private readonly blank: WebGLTexture
  private readonly tiles: Tile[]
  private readonly anisotropy: EXT_texture_filter_anisotropic | null
  private readonly view: View = { ...REST }
  private readonly arrived: Array<{ tile: Tile; image: ImageBitmap }> = []
  /** Called when a picture lands while nothing is being drawn. */
  wake: () => void = () => {}
  /** The screen the visitor came from, still showing the frame they left it on. */
  private carried: { tile: Tile; texture: WebGLTexture; shape: number } | null = null
  /** That tile on its way between filling the screen and hanging in its place. */
  private flight: { screen: Rect; t: number; home: boolean; done: () => void } | null = null
  private slots: Tile[] = []
  private top = 0
  private scroll = 0
  private speed = 0
  private clock = 0
  /** Pictures on the GPU. */
  private held = 0
  private typeKey = ""
  private asking = 0
  private dpr = 0

  constructor(items: readonly WallItem[]) {
    const gl = this.canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" })
    if (!gl) throw new Error("no webgl2")
    this.gl = gl
    this.glow = compile(gl, GLOW_VERT, GLOW_FRAG)
    this.back = compile(gl, WALL_VERT, WALL_FRAG)
    this.face = compile(gl, TILE_VERT, TILE_FRAG)
    this.anisotropy = gl.getExtension("EXT_texture_filter_anisotropic")

    this.tileMesh = this.mesh(...TILE_STEPS)
    this.wallMesh = this.mesh(...WALL_STEPS)
    // Half floats, so faint light adds up smoothly; plain bytes where there are none.
    this.fine = Boolean(gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float"))
    this.light = [this.texture(), this.texture()]
    this.lightBuffer = gl.createFramebuffer()
    gl.enable(gl.BLEND)

    this.blank = this.texture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([20, 20, 20, 255]))
    this.type = this.texture()

    this.tiles = items.map((item) => ({
      item,
      slot: -1,
      x: 0,
      y: 0,
      z: 0,
      show: 0,
      bright: 1,
      ring: 0,
      tipX: 0,
      tipY: 0,
      wait: 0,
      loaded: 0,
      texture: null,
      asked: false,
      seen: 0,
    }))
  }

  private mesh(across: number, down: number): Mesh {
    const { gl } = this
    const at: number[] = []
    const index: number[] = []
    for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) at.push(i / across, j / down)
    for (let j = 0; j < down; j++)
      for (let i = 0; i < across; i++) {
        const a = j * (across + 1) + i
        const b = a + across + 1
        index.push(a, a + 1, b, b, a + 1, b + 1)
      }
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(at), gl.STATIC_DRAW)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    return { vao, count: index.length }
  }

  /** Size the light buffer to the view. */
  private sizeLight() {
    const { gl } = this
    const w = Math.max(1, Math.round(this.space.width / LIGHT_SCALE))
    const h = Math.max(1, Math.round(this.space.height / LIGHT_SCALE))
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.lightBuffer)
    this.light.forEach((t, i) => {
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      if (this.fine) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null)
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0)
    })
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    this.lightSize = [w, h]
  }

  private texture(): WebGLTexture {
    const { gl } = this
    const t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    return t
  }

  /* ── Layout ─────────────────────────────────────────────────────────── */

  resize(width: number, height: number, dpr: number) {
    this.space = spaceFor(width, height)
    this.dpr = dpr
    this.canvas.width = Math.round(width * dpr)
    this.canvas.height = Math.round(height * dpr)
    this.sizeLight()
    this.place()
    this.drawn = { w: this.grid.tileW, h: this.grid.tileH }
    for (const t of this.slots) {
      const [x, y] = this.home(t.slot)
      t.x = x
      t.y = y
    }
  }

  /** Which tiles are up, in order. The rest step back out of the light. */
  show(ids: readonly string[]) {
    const order = new Map(ids.map((id, i) => [id, i]))
    this.slots = []
    for (const t of this.tiles) {
      t.slot = order.get(t.item.id) ?? -1
      if (t.slot >= 0) this.slots[t.slot] = t
    }
    this.place()
    for (const t of this.slots) {
      // One that was out of sight comes forward where it now belongs.
      if (t.show < 0.02) {
        const [x, y] = this.home(t.slot)
        t.x = x
        t.y = y
        t.z = -420
      }
    }
  }

  /** The wall comes together outwards from one tile. */
  enter(from: number) {
    const [fx, fy] = this.home(Math.max(0, from))
    for (const t of this.slots) {
      const far = Math.hypot(t.x - fx, t.y - fy) / this.space.height
      t.show = t.slot === from ? 1 : 0
      t.z = t.slot === from ? 0 : -300
      t.wait = t.slot === from ? 0 : Math.min(0.22, far * 0.2)
    }
  }

  /** Hang the live screen's own last frame in a slot, in place of its picture. */
  carry(slot: number, photo: HTMLCanvasElement) {
    this.putDown()
    const { gl } = this
    const texture = this.texture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo)
    gl.generateMipmap(gl.TEXTURE_2D)
    if (this.anisotropy) gl.texParameteri(gl.TEXTURE_2D, this.anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 4)
    this.carried = { tile: this.slots[slot], texture, shape: photo.width / photo.height }
  }

  /** Whether this slot shows the live screen's last frame. */
  carries(slot: number): boolean {
    return slot >= 0 && this.carried?.tile.slot === slot
  }

  private putDown() {
    if (this.carried) this.gl.deleteTexture(this.carried.texture)
    this.carried = null
    this.flight = null
  }

  /**
   * Take the carried tile from filling `screen` to its place on the wall, or
   * back out. It is the same tile throughout, so there is nothing to swap at
   * either end: full size it is the live canvas's frame, pixel for pixel.
   */
  fly(screen: Rect, home: boolean, done: () => void = () => {}) {
    this.flight = { screen, t: 0, home, done }
  }

  get flying(): boolean {
    return this.flight !== null
  }

  /** How far a tile has landed: 1 for all but the one in flight. */
  private landed(t: Tile): number {
    const f = this.flight
    if (!f || t !== this.carried?.tile) return 1
    // Off gently, so the first frame is not already a jump, and a long settle.
    const k = 1 - (1 - f.t ** 1.3) ** 3.6
    return f.home ? k : 1 - k
  }

  /** The scroll was set, not scrolled: no rush of speed for it. */
  jump(scroll: number) {
    this.scroll = scroll
    this.speed = 0
  }

  /** Same layout, different sharpness. */
  sharpen(dpr: number) {
    this.canvas.width = Math.round(this.space.width * dpr)
    this.canvas.height = Math.round(this.space.height * dpr)
  }

  /** Skip every animation and be where the grid says. */
  settle() {
    for (const t of this.tiles) {
      t.wait = 0
      if (t.slot < 0) t.show = 0
      else {
        ;[t.x, t.y] = this.home(t.slot)
        t.show = 1
        t.z = this.depth(t)
      }
    }
  }

  private place() {
    this.grid = gridFor(this.space, this.slots.length)
    if (this.dpr > 0) this.drawType(this.dpr)
    const { height } = this.space
    const { pitchY, tileH, label } = this.grid
    const rows = Math.ceil(this.slots.length / this.grid.columns)
    const natural = this.space.width < 640 ? 84 : height * 0.2
    // A few results hang in the middle of the view instead of under its top edge.
    const slack = (height - (rows * pitchY - (pitchY - tileH - label))) / 2
    this.top = Math.max(natural, slack)
  }

  /** The length of the scroll, in pixels, with room to bring the last row up. */
  get length(): number {
    const rows = Math.ceil(this.slots.length / this.grid.columns)
    const { height } = this.space
    const end = this.top + rows * this.grid.pitchY + height * (this.space.width < 640 ? 0.1 : 0.17)
    return Math.max(height, end)
  }

  /** The scroll that puts a slot in the middle of the view. */
  scrollTo(slot: number): number {
    return Math.max(0, Math.min(this.length - this.space.height, this.home(slot)[1] - this.space.height / 2))
  }

  /** Where a slot hangs: across from the middle, and down from the top. */
  private home(slot: number): [number, number] {
    const { columns, pitchX, pitchY, tileH } = this.grid
    const row = Math.floor(slot / columns)
    // A row that is not full hangs in the middle.
    const inRow = Math.min(columns, this.slots.length - row * columns)
    return [((slot % columns) - (inRow - 1) / 2) * pitchX, this.top + row * pitchY + tileH / 2]
  }

  /** Tiles stand a little off the wall, each by its own amount. */
  private depth(t: Tile): number {
    return (hash(t.item.id) - 0.4) * (this.space.width < 640 ? 22 : 46)
  }

  /* ── Finding things ─────────────────────────────────────────────────── */

  private quad(t: Pick<Tile, "x" | "y" | "z">, below: number, view = this.view): Point[] {
    const { w: tileW, h: tileH } = this.drawn
    const y = this.space.height / 2 - (t.y - this.scroll)
    const [kx, ky] = unbent(this.space, t.z)
    const at = (sx: number, dy: number) => project(this.space, view, t.x + (sx * tileW * kx) / 2, y + dy * ky, t.z)
    return [at(-1, tileH / 2), at(1, tileH / 2), at(1, -tileH / 2 - below), at(-1, -tileH / 2 - below)]
  }

  /** The slot under a point in the view, or -1. */
  pick(px: number, py: number): number {
    // Behind the search box or the caption, the wall is only a backdrop.
    const { width, height } = this.space
    if (width >= 640 && (py < 72 || py > height - CAPTION)) return -1
    let best = -1
    let z = -Infinity
    for (const t of this.slots) {
      if (!this.near(t) || t.show < 0.3 || t.z <= z) continue
      if (!inQuad(px, py, this.quad(t, this.grid.label))) continue
      best = t.slot
      z = t.z
    }
    return best
  }

  /** The box a slot's picture fills in the view right now. */
  rect(slot: number): Rect | null {
    const t = this.slots[slot]
    return t ? this.box(this.quad(t, 0)) : null
  }

  /**
   * Keyframes that take a flat element of the picture's size, at the top left
   * of the view, from lying on the bent wall to facing you, a little closer.
   * Written out corner by corner, because a browser blending two perspective
   * matrices swings the picture somewhere else on the way.
   */
  lift(slot: number, grown: number): Keyframe[] {
    const from = this.quad(this.slots[slot], 0)
    const { left, top, width, height } = this.box(from)
    const w = width * grown
    const h = height * grown
    const x = Math.max(8, Math.min(this.space.width - w - 8, left - (w - width) / 2))
    const y = Math.max(8, Math.min(this.space.height - h - 8, top - (h - height) / 2))
    const to: Point[] = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ]
    return Array.from({ length: LIFT_STEPS + 1 }, (_, i) => {
      const k = 1 - (1 - i / LIFT_STEPS) ** 4
      const now = from.map(([ax, ay], c): Point => [ax + (to[c][0] - ax) * k, ay + (to[c][1] - ay) * k])
      return { transform: laidOver(width, height, now) }
    })
  }

  private box(q: readonly Point[]): Rect {
    // Straight edges through the middles: a picture on the bend is a trapezoid.
    const left = (q[0][0] + q[3][0]) / 2
    const right = (q[1][0] + q[2][0]) / 2
    const top = (q[0][1] + q[1][1]) / 2
    const bottom = (q[2][1] + q[3][1]) / 2
    return { left, top, width: right - left, height: bottom - top }
  }

  /**
   * Where a slot's link belongs inside the scrolled content. Rows in view sit
   * over their pictures, or where those are heading if they are still on the
   * way; the rest wait at their place on the flat grid.
   */
  flat(slot: number): Rect {
    const t = this.slots[slot]
    const { tileW, tileH } = this.grid
    const [x, y] = this.home(slot)
    if (t && this.near({ y })) {
      const r = this.box(this.quad({ x, y, z: this.depth(t) }, 0, REST))
      return { ...r, top: r.top + this.scroll }
    }
    return { left: this.space.width / 2 + x - tileW / 2, top: y - tileH / 2, width: tileW, height: tileH }
  }

  /** The slot nearest the middle of the view. */
  get middle(): number {
    let best = -1
    let least = Infinity
    for (const t of this.slots) {
      const far = Math.hypot(t.x, t.y - this.scroll - this.space.height / 2)
      if (far < least) {
        least = far
        best = t.slot
      }
    }
    return best
  }

  /** Going too fast to be pointing at anything. */
  get rushing(): boolean {
    return Math.abs(this.speed) > 0.12
  }

  /** Facing you, rather than over the horizon or off the screen. */
  inView(slot: number): boolean {
    const r = this.rect(slot)
    return r !== null && this.near(this.slots[slot]) && r.top > -r.height / 2 && r.top < this.space.height - r.height / 2
  }

  private near(t: Pick<Tile, "y">): boolean {
    const y = this.space.height / 2 - (t.y - this.scroll)
    return Math.abs(y) / this.space.roll < HORIZON + (this.grid.tileH * 0.5) / this.space.roll
  }

  /* ── Pictures ───────────────────────────────────────────────────────── */

  private async ask(t: Tile) {
    t.asked = true
    this.asking++
    try {
      const response = await fetch(thumbUrl(t.item.id))
      if (!response.ok) return
      // Decoded off the main thread; only the upload happens here.
      const image = await createImageBitmap(await response.blob())
      this.arrived.push({ tile: t, image })
      this.wake()
    } catch {
      // Offline: the tile keeps its colour, and the next visit asks again.
      t.asked = false
    } finally {
      this.asking--
    }
  }

  /** Start on the pictures around one tile before the wall is on the page. */
  warm(from: number) {
    this.tiles
      .map((t, i) => ({ t, far: Math.abs(i - from) }))
      .filter(({ t, far }) => !t.asked && far <= KEEP_CLOSED / 2)
      .sort((a, b) => a.far - b.far)
      .forEach(({ t }) => void this.ask(t))
  }

  private upload() {
    const { gl } = this
    for (const { tile, image } of this.arrived.splice(0, UPLOADS)) {
      tile.texture = this.texture()
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
      gl.generateMipmap(gl.TEXTURE_2D)
      if (this.anisotropy) gl.texParameteri(gl.TEXTURE_2D, this.anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 4)
      image.close()
    }
  }

  private trim(keep: number) {
    const held = this.tiles.filter((t) => t.texture).sort((a, b) => b.seen - a.seen)
    for (const t of held.slice(keep)) {
      this.gl.deleteTexture(t.texture)
      t.texture = null
      t.asked = false
      t.loaded = 0
    }
  }

  /** The Archive closed: keep what was last in view and give the rest back. */
  rest() {
    this.putDown()
    this.trim(KEEP_CLOSED)
  }

  /** Every name, set once in the page's own face and drawn from a texture. */
  private drawType(dpr: number) {
    const { gl } = this
    const { tileW, label } = this.grid
    const key = `${tileW.toFixed(1)} ${dpr}`
    if (key === this.typeKey) return
    this.typeKey = key
    const k = Math.min(2.5, dpr * 1.25)
    const w = Math.ceil(tileW * k)
    const h = Math.ceil(label * k)
    const across = Math.max(1, Math.floor(4096 / w))
    const sheet = document.createElement("canvas")
    sheet.width = across * w
    sheet.height = Math.ceil(this.tiles.length / across) * h
    const c = sheet.getContext("2d")
    if (!c) return
    const css = getComputedStyle(document.documentElement)
    const sans = css.fontFamily
    const mono = css.getPropertyValue("--font-mono") || "monospace"
    c.textBaseline = "alphabetic"
    this.tiles.forEach((t, i) => {
      const x = (i % across) * w
      const y = Math.floor(i / across) * h
      const base = y + 21 * k
      c.font = `500 ${10.5 * k}px ${mono}`
      c.fillStyle = "rgb(243 241 236 / 0.6)"
      const number = c.measureText(t.item.number).width
      c.fillText(t.item.number, x + w - number - k, base)
      c.font = `500 ${14 * k}px ${sans}`
      c.fillStyle = "rgb(243 241 236)"
      let name = t.item.name
      const room = w - number - 12 * k
      while (name.length > 1 && c.measureText(name).width > room) name = `${name.slice(0, -2).trimEnd()}…`
      c.fillText(name, x + k, base)
    })
    gl.bindTexture(gl.TEXTURE_2D, this.type)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.generateMipmap(gl.TEXTURE_2D)
    this.cell = { across, w: w / sheet.width, h: h / sheet.height }
  }

  private cell = { across: 1, w: 1, h: 1 }

  /* ── A frame ────────────────────────────────────────────────────────── */

  /**
   * Move everything on by `dt` and draw. Returns whether anything is still
   * moving; when it is not, the caller can stop asking for frames.
   */
  frame(dt: number, input: { scroll: number; pointer: Point | null; lit: number; ringed: boolean; still: boolean }) {
    this.clock += dt
    const { space, view, grid } = this
    const moved = input.scroll - this.scroll
    this.scroll = input.scroll
    const rate = Math.max(-1, Math.min(1, moved / Math.max(dt, 0.004) / (space.height * 5)))
    this.speed = ease(this.speed, input.still ? 0 : rate, Math.abs(rate) > Math.abs(this.speed) ? 9 : 5, dt)

    // The faster the scroll, the further back you stand and the more you see.
    const fast = Math.abs(this.speed)
    const px = input.pointer ? input.pointer[0] / space.width - 0.5 : 0
    const py = input.pointer ? 0.5 - input.pointer[1] / space.height : 0
    const before = { ...view }
    view.back = fast * space.eye * (space.width < 640 ? 0.16 : 0.24)
    view.lean = this.speed * 0.1
    view.eyeX = ease(view.eyeX, input.still ? 0 : px * 150, 7, dt)
    view.eyeY = ease(view.eyeY, input.still ? 0 : py * 90, 7, dt)
    let busy =
      Math.abs(this.speed) > 0.0008 ||
      Math.abs(view.eyeX - before.eyeX) > 0.02 ||
      Math.abs(view.eyeY - before.eyeY) > 0.02 ||
      moved !== 0
    if (!busy) this.speed = 0

    this.upload()
    const lit = this.slots[input.lit]
    const size = this.drawn
    if (Math.abs(size.w - grid.tileW) > 0.1) busy = true
    size.w = ease(size.w, grid.tileW, input.still ? 1e3 : 9, dt)
    size.h = ease(size.h, grid.tileH, input.still ? 1e3 : 9, dt)
    this.held = 0
    for (const t of this.tiles) {
      if (this.step(t, lit, dt, input)) busy = true
      if (t.texture) this.held++
    }
    if (this.held > KEEP) this.trim(KEEP)
    const f = this.flight
    // Opening the Archive makes for a slow frame or two. That should delay the
    // flight, not skip the start of it.
    if (f) f.t = Math.min(1, f.t + Math.min(dt, f.t < 0.05 ? 1 / 60 : 1 / 15) / FLIGHT)
    this.draw()
    this.request()
    if (f && f.t === 1) {
      this.flight = null
      f.done()
    }
    return busy || f !== null || this.arrived.length > 0 || grid.columns === 0
  }

  private step(
    t: Tile,
    lit: Tile | undefined,
    dt: number,
    input: { pointer: Point | null; ringed: boolean; still: boolean }
  ): boolean {
    const up = t.slot >= 0
    if (!up && t.show === 0) return false
    if (t.wait > 0) {
      t.wait -= dt
      return true
    }
    let [hx, hy] = up ? this.home(t.slot) : [t.x, t.y]
    const isLit = t === lit
    let z = up ? this.depth(t) : -420
    let bright = 1
    let tipX = 0
    let tipY = 0
    if (isLit) {
      z = this.space.width < 640 ? 40 : input.ringed ? 60 : 105
      bright = 1.06
      if (input.pointer && !input.still) {
        const r = this.rect(t.slot)
        if (r) {
          tipX = -Math.max(-1, Math.min(1, ((input.pointer[0] - r.left) / r.width) * 2 - 1)) * 0.13
          tipY = Math.max(-1, Math.min(1, ((input.pointer[1] - r.top) / r.height) * 2 - 1)) * 0.16
        }
      }
    } else if (lit && up && input.pointer) {
      // Its neighbours make room.
      const dx = hx - lit.x
      const dy = hy - lit.y
      const far = Math.hypot(dx, dy * 1.3) / (this.grid.pitchX * 1.7)
      const near = Math.exp(-far * far)
      z -= near * 46
      hx += (dx / this.grid.pitchX) * near * 20
      hy += (dy / this.grid.pitchY) * near * 30
      bright = 0.72 + 0.28 * Math.min(1, far * 0.35)
    }
    const to = [hx, hy, z, up ? 1 : 0, bright, isLit && input.ringed ? 1 : 0, tipX, tipY, t.texture ? 1 : 0]
    const was = [t.x, t.y, t.z, t.show, t.bright, t.ring, t.tipX, t.tipY, t.loaded]
    const quick = input.still ? 1e3 : 1
    t.x = ease(t.x, hx, 9 * quick, dt)
    t.y = ease(t.y, hy, 9 * quick, dt)
    t.z = ease(t.z, z, 10 * quick, dt)
    t.show = ease(t.show, up ? 1 : 0, 11 * quick, dt)
    t.bright = ease(t.bright, bright, 10 * quick, dt)
    t.ring = ease(t.ring, to[5], 20 * quick, dt)
    t.tipX = ease(t.tipX, tipX, 11 * quick, dt)
    t.tipY = ease(t.tipY, tipY, 11 * quick, dt)
    t.loaded = ease(t.loaded, to[8], 9 * quick, dt)
    if (!up && t.show < 0.01) t.show = 0
    const slack = [0.05, 0.05, 0.05, 0.004, 0.004, 0.01, 5e-4, 5e-4, 0.004]
    return to.some((v, i) => Math.abs(v - was[i]) > slack[i])
  }

  /** Fetch what is in view at once, then the nearest of the rest a few at a time. */
  private request() {
    const middle = this.scroll + this.space.height / 2
    const rest: Tile[] = []
    for (const t of this.slots) {
      if (this.near(t)) {
        t.seen = this.clock
        if (!t.asked) void this.ask(t)
      } else if (!t.asked) rest.push(t)
    }
    if (this.asking >= AHEAD || rest.length === 0 || this.held >= KEEP) return
    rest.sort((a, b) => Math.abs(a.y - middle) - Math.abs(b.y - middle))
    for (const t of rest.slice(0, AHEAD - this.asking)) void this.ask(t)
  }

  private common(p: Program) {
    const { gl, space, view } = this
    gl.useProgram(p.program)
    gl.uniform2f(p.at("uView"), space.width, space.height)
    gl.uniform4f(p.at("uSpace"), space.eye, space.wrap, space.roll, view.back)
    gl.uniform3f(p.at("uLook"), view.eyeX, view.eyeY, view.lean)
    gl.uniform2f(p.at("uHalf"), this.drawn.w / 2, this.drawn.h / 2)
    gl.uniform1i(p.at("uPicture"), 0)
  }

  private paint(p: Program, t: Tile, gain = 1) {
    const { gl } = this
    const own = this.carried?.tile === t ? this.carried : null
    const land = this.landed(t)
    const { w, h } = this.drawn
    // The frame it is cut to right now, which in flight is not yet the tile's.
    let frame = w / h
    if (this.flight && land < 1) {
      const { screen } = this.flight
      const wide = this.rect(t.slot)?.width ?? w
      frame = (screen.width + (wide - screen.width) * land) / (screen.height + ((wide * h) / w - screen.height) * land)
      const { width, height } = this.space
      gl.uniform4f(
        p.at("uFrom"),
        ((screen.left + screen.width / 2) / width) * 2 - 1,
        1 - ((screen.top + screen.height / 2) / height) * 2,
        screen.width / width,
        screen.height / height
      )
    }
    const shape = frame / (own?.shape ?? PICTURE)
    gl.uniform2f(p.at("uCover"), Math.min(1, shape), Math.min(1, 1 / shape))
    gl.uniform1f(p.at("uBias"), own ? 0 : 0.7)
    gl.uniform1f(p.at("uLand"), land)
    gl.bindTexture(gl.TEXTURE_2D, own?.texture ?? t.texture ?? this.blank)
    gl.uniform3f(p.at("uTile"), t.x, this.space.height / 2 - (t.y - this.scroll), t.z)
    gl.uniform3fv(p.at("uAccent"), rgb(t.item.accent))
    gl.uniform1f(p.at("uLoaded"), own ? 1 : t.loaded)
    gl.uniform1f(p.at("uShow"), t.show)
    gl.uniform1f(p.at("uBright"), t.bright * gain)
    gl.drawElements(gl.TRIANGLES, this.tileMesh.count, gl.UNSIGNED_SHORT, 0)
  }

  private draw() {
    const { gl, grid } = this
    const narrow = this.space.width < 640
    // Furthest first, and the one in flight in front of everything.
    const over = this.flight ? this.carried?.tile : undefined
    const seen = this.tiles
      .filter((t) => t === over || (t.show > 0.004 && this.near(t)))
      .sort((a, b) => Number(a === over) - Number(b === over) || a.z - b.z)
    const behind = narrow ? WALL_Z * 0.6 : WALL_Z

    // First the light they throw on the wall, all added up, small.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.lightBuffer)
    gl.viewport(0, 0, ...this.lightSize)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.activeTexture(gl.TEXTURE0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.bindVertexArray(this.tileMesh.vao)
    this.common(this.glow)
    const reach = Math.min(grid.tileW * 0.62, 190)
    gl.uniform2f(this.glow.at("uReach"), reach, reach)
    gl.uniform1f(this.glow.at("uWall"), behind)
    gl.uniform1f(this.glow.at("uGap"), narrow ? 34 : 58)
    // A tile that comes forward turns its light up.
    for (const t of seen) this.paint(this.glow, t, (1 + (Math.max(0, t.z - 40) / 65) * 1.4) * this.landed(t) ** 2)

    // Then the wall that catches it, once.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.clearColor(5 / 255, 5 / 255, 5 / 255, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.disable(gl.BLEND)
    gl.bindVertexArray(this.wallMesh.vao)
    this.common(this.back)
    gl.bindTexture(gl.TEXTURE_2D, this.light[0])
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.light[1])
    gl.uniform1i(this.back.at("uLeft"), 0)
    gl.uniform1i(this.back.at("uRight"), 1)
    gl.uniform2f(this.back.at("uPixels"), this.canvas.width, this.canvas.height)
    // Wide enough to run off both sides, however far back you stand.
    const across = Math.min(this.space.wrap * 1.5, this.space.width * 0.9)
    gl.uniform2f(this.back.at("uExtent"), across, this.space.roll * 1.02)
    gl.uniform1f(this.back.at("uWall"), behind)
    gl.uniform1f(this.back.at("uRib"), narrow ? 9 : 13)
    gl.drawElements(gl.TRIANGLES, this.wallMesh.count, gl.UNSIGNED_SHORT, 0)
    gl.enable(gl.BLEND)
    gl.bindVertexArray(this.tileMesh.vao)

    // Then the tiles.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    this.common(this.face)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.type)
    gl.uniform1i(this.face.at("uType"), 1)
    gl.uniform1f(this.face.at("uLabel"), grid.label)
    gl.uniform1f(this.face.at("uFloor"), narrow ? 1 : (CAPTION * this.canvas.height) / this.space.height)
    gl.activeTexture(gl.TEXTURE0)
    const { w, h } = this.cell
    for (const t of seen) {
      const i = this.tiles.indexOf(t)
      gl.uniform4f(this.face.at("uTypeAt"), (i % this.cell.across) * w, Math.floor(i / this.cell.across) * h, w, h)
      gl.uniform2f(this.face.at("uTip"), t.tipX, t.tipY)
      gl.uniform1f(this.face.at("uRing"), t.ring)
      this.paint(this.face, t)
    }
  }

  get lost(): boolean {
    return this.gl.isContextLost()
  }
}
