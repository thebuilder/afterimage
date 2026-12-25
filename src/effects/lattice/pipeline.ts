import { draw, effect, geometry, sampler, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { icosphere, orbit, orthographicCamera, perspectiveCamera } from "vgpu/scene"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface LatticeSources {
  readonly mesh: Wgsl
  readonly core: Wgsl
  readonly shadow: Wgsl
  readonly glow: Wgsl
  readonly present: Wgsl
}

/** Direction to the window, the same one the shaders light by. */
const KEY = [-0.62, 0.62, 0.48].map((v) => v / Math.hypot(0.62, 0.62, 0.48))

type V3 = readonly [number, number, number]
const unit = (v: V3): V3 => {
  const l = Math.hypot(...v)
  return [v[0] / l, v[1] / l, v[2] / l]
}
const between = (a: V3, b: V3) => unit([a[0] + b[0], a[1] + b[1], a[2] + b[2]])

/** An icosahedron split `subdivisions` times, as loose triangles. */
function facets(subdivisions: number) {
  const t = (1 + Math.sqrt(5)) / 2
  const v = (
    [
      [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
      [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
      [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
    ] as V3[]
  ).map(unit)
  // Twenty faces, three vertex numbers each, as base 12 digits.
  const faces = "0b5 051 017 07a 0ab 159 5b4 ba2 a76 718 394 342 326 368 389 495 24b 62a 867 981"
  let tris = faces.split(" ").map((f) => [...f].map((c) => v[parseInt(c, 12)]))
  for (let i = 0; i < subdivisions; i++) {
    tris = tris.flatMap(([a, b, c]) => {
      const ab = between(a, b)
      const bc = between(b, c)
      const ca = between(c, a)
      return [
        [a, ab, ca],
        [b, bc, ab],
        [c, ca, bc],
        [ab, bc, ca],
      ]
    })
  }
  return tris
}

/** Cut a sphere into free-standing plates: every triangle becomes a prism with
 *  its own top and three cut sides, so it can move without its neighbours. */
function plates(subdivisions: number) {
  const data: number[] = []
  for (const corners of facets(subdivisions)) {
    const middle = [0, 1, 2].map((a) => (corners[0][a] + corners[1][a] + corners[2][a]) / 3)
    const put = (corner: number, side: number, foot: number) =>
      data.push(...corners[corner], ...middle, side, foot, corner)
    put(0, 0, 0)
    put(1, 0, 0)
    put(2, 0, 0)
    for (let k = 0; k < 3; k++) {
      const next = (k + 1) % 3
      put(k, 1, 0)
      put(k, 1, 1)
      put(next, 1, 0)
      put(next, 1, 0)
      put(k, 1, 1)
      put(next, 1, 1)
    }
  }
  return new Float32Array(data)
}

export function createLattice(setup: EffectSetup, src: LatticeSources): EffectInstance {
  const { gpu, target, quality } = setup

  const dims = (w: number, h: number): [number, number] => [
    Math.max(2, Math.round(w * quality)),
    Math.max(2, Math.round(h * quality)),
  ]
  const [w0, h0] = dims(target.size[0], target.size[1])

  // A Surface has no depth attachment, so anything that needs a depth test has
  // to render offscreen and get composited across.
  const scene = makeTarget(gpu, {
    size: [w0, h0],
    format: "rgba8unorm",
    depth: true,
    msaa: true,
  })
  const small = (w: number, h: number): [number, number] => [
    Math.max(2, Math.round(w / 4)),
    Math.max(2, Math.round(h / 4)),
  ]
  const glow = makeTarget(gpu, { size: small(w0, h0), format: "rgba16float" })
  const linear = sampler(gpu, { minFilter: "linear", magFilter: "linear" })

  const cut = plates(3)
  const shell = geometry(gpu, {
    buffers: [
      {
        attributes: { position: "float32x3", normal: "float32x3", kind: "float32x3" },
        data: cut,
      },
    ],
    vertexCount: cut.length / 9,
  })
  // The window's own view of the shell, so tall plates shade their neighbours.
  const shade = makeTarget(gpu, { size: [1024, 1024], format: "rgba16float", depth: true })
  const shadow = draw(gpu, { shader: src.shadow, geometry: shell, cull: "back" })
  const mesh = draw(gpu, {
    shader: src.mesh,
    geometry: shell,
    cull: "back",
    set: { shadow: shade.color },
  })
  const core = draw(gpu, {
    shader: src.core,
    geometry: geometry(gpu, icosphere({ radius: 1, subdivisions: 4 })),
    cull: "back",
  })
  const bright = effect(gpu, src.glow, { set: { samp: linear } })
  const present = effect(gpu, src.present, { set: { samp: linear } })

  let lastDims: readonly [number, number] = [w0, h0]
  // How far the plates facing the pointer open. It eases rather than following
  // the pointer's own decay, so the shell settles shut instead of snapping.
  let open = 0.5
  let mouse = [0.5, 0.5]
  let held = false
  let tap = 1000
  let tapAim = [0, 0, 1]

  const camera = perspectiveCamera({
    fov: 42,
    aspect: w0 / Math.max(h0, 1),
    position: [0, 0.6, 4.2],
    target: [0, 0, 0],
  })

  const sun = orthographicCamera({
    left: -1.75,
    right: 1.75,
    bottom: -1.75,
    top: 1.75,
    near: 1,
    far: 7,
    position: KEY.map((v) => v * 4) as [number, number, number],
    target: [0, 0, 0],
  })

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const spin = inputs.controls.spin ?? 1
    const ease = 1 - Math.exp(-inputs.dt * 9)
    mouse = mouse.map((v, i) => v + (inputs.mouse[i] - v) * ease)
    const mx = (mouse[0] - 0.5) * 0.9 + 0.12
    const my = (mouse[1] - 0.5) * 0.8

    // The ball sits right of centre on a wide screen and high on a phone, clear
    // of the headline; the camera steps back until it fits a narrow one.
    const aspect = lastDims[0] / Math.max(lastDims[1], 1)
    const wide = Math.min(1, Math.max(0, (aspect - 0.8) / 0.7))
    const dist = 4.6 / Math.min(1, 0.34 + aspect * 0.56)
    const shift = [0.34 * wide, 0.05 + 0.13 * (1 - wide)]

    // The camera is a scene node: `position` is a live Float32Array, so it is
    // moved through set() and re-aimed with lookAt() rather than reassigned.
    const eye: [number, number, number] = [
      Math.sin(mx) * dist,
      dist * (0.16 + my * 0.3),
      Math.cos(mx) * dist,
    ]
    camera.set({ position: eye })
    camera.lookAt([0, 0, 0])

    // The pointer as a direction out of the sphere's centre: across the screen
    // in the camera's own right and up, and partly toward the eye, so the
    // plates that open are the ones you are pointing at.
    const len = Math.hypot(...eye)
    const back = eye.map((v) => v / len)
    const rl = Math.hypot(back[2], back[0]) || 1
    const right = [back[2] / rl, 0, -back[0] / rl]
    const up = [
      back[1] * right[2] - back[2] * right[1],
      back[2] * right[0] - back[0] * right[2],
      back[0] * right[1] - back[1] * right[0],
    ]
    // Where the hand meets the ball, in ball radii, then the front of the ball
    // there. Off the ball it slides round to the rim.
    const reach = dist * Math.tan((21 * Math.PI) / 180)
    let px = ((mouse[0] - 0.5) * 2 - shift[0]) * aspect * reach
    let py = ((0.5 - mouse[1]) * 2 - shift[1]) * reach
    const off = Math.hypot(px, py)
    const hold = Math.min(1, 1.08 / Math.max(off, 1e-4)) / 1.12
    px *= hold
    py *= hold
    const pz = Math.sqrt(Math.max(0, 1 - px * px - py * py))
    const aim = [0, 1, 2].map((i) => right[i] * px + up[i] * py + back[i] * pz)
    const near = 1 - Math.min(1, Math.max(0, (off - 1.5) / 1.2)) * 0.6
    const want = (0.40 + 0.60 * Math.min(1, inputs.pointer * 2)) * near + (inputs.pressed ? 0.5 : 0)
    open += (want - open) * Math.min(1, inputs.dt * 5)
    tap += inputs.dt
    if (inputs.pressed && !held) {
      tap = 0
      tapAim = aim
    }
    held = inputs.pressed ?? false

    // Slide the picture in clip space: every point moves by the same share of
    // the screen, so the ball keeps its shape.
    const vp = Float32Array.from(camera.viewProjection)
    for (let c = 0; c < 4; c++) {
      vp[c * 4] += vp[c * 4 + 3] * shift[0]
      vp[c * 4 + 1] += vp[c * 4 + 3] * shift[1]
    }

    const model = {
      // radius 0, because orbit() defaults to a real orbit and would carry the
      // sphere off to one side of the frame. Here it is only wanted for spin.
      model: orbit(inputs.time * 0.18 * spin, { radius: 0 }),
    }
    const shape = {
      time: inputs.time,
      morph: inputs.controls.morph ?? 0.26,
      facets: inputs.controls.facets ?? 7,
      tap: Math.min(tap, 100),
      aim,
      open,
      eye,
      tapAim,
    }
    const light = { viewProjection: sun.viewProjection }
    mesh.set({ camera: { viewProjection: vp }, model, shape, sun: light })
    shadow.set({ model, shape, sun: light })
    core.set({ camera: { viewProjection: vp }, core: { time: inputs.time, radius: 0.83 } })

    // clearDepth defaults to 1 and the draw defaults to less-equal, so the
    // standard depth setup needs nothing said here.
    frame.pass({ target: shade, clear: [100, 0, 0, 1] }, shadow)
    frame.pass({ target: scene, clear: [0, 0, 0, 0] }, (pass) => {
      pass.draw(core)
      pass.draw(mesh)
    })

    bright.set({ src: scene.color })
    frame.pass(glow, bright)
    present.set({
      src: scene.color,
      glow: glow.color,
      present: {
        texel: scene.texelSize,
        middle: [0.5 + shift[0] / 2, 0.5 - shift[1] / 2],
        aspect,
        // Ball radius as a share of the screen height.
        size: 0.5 / (dist * Math.tan((21 * Math.PI) / 180)),
      },
    })
    frame.pass(tgt, present)
  }

  return {
    render,
    resize(width, height) {
      const [w, h] = dims(width, height)
      // Rounding means many surface resizes land on identical buffer dimensions.
      // The camera aspect derives from the same w/h, so nothing changes either.
      if (w === lastDims[0] && h === lastDims[1]) return
      lastDims = [w, h]
      scene.resize([w, h])
      glow.resize(small(w, h))
      camera.set({ aspect: w / Math.max(h, 1) })
    },
    dispose() {
      release(scene)
      release(shade)
      release(glow)
    },
  }
}
