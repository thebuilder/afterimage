import * as THREE from "three"
import { breathe, meanwhile } from "@/lib/breathe"

/** Something a scene draws: a whole scene, or one material on a full-frame quad, and where it goes. */
export type Pass = readonly [what: THREE.Object3D | THREE.Material, camera: THREE.Camera, target: THREE.WebGLRenderTarget | null]

/**
 * A renderer for a hero scene. three asks the driver about every program it
 * links in case one failed, and each question waits for the answer. Only worth
 * it while developing.
 */
export function openRenderer(canvas: HTMLCanvasElement, options: THREE.WebGLRendererParameters = {}) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: true,
    ...options,
  })
  renderer.debug.checkShaderErrors = import.meta.env.DEV
  return renderer
}

/**
 * For a texture drawn once with canvas 2D. Kept off the GPU: a page of fine
 * strokes can hold that up for longer than the rest of the scene takes to load,
 * and the effect on screen with it.
 */
export const pen = (canvas: HTMLCanvasElement) => canvas.getContext("2d", { willReadFrequently: true })!

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Resolves once the GPU has finished what it was given, without holding the page while it does. */
const gpuIdle = (renderer: THREE.WebGLRenderer) => meanwhile(idle(renderer))

async function idle(renderer: THREE.WebGLRenderer, limit = 4000) {
  const gl = renderer.getContext() as WebGL2RenderingContext
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  if (!fence) return
  gl.flush()
  const until = performance.now() + limit
  do await pause(4)
  while (!gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() < until)
  gl.deleteSync(fence)
}

const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide }

/**
 * What the shadow map will draw. three makes these programs itself, the first
 * time a shadow is rendered, and waits for each. So stand-ins with the same
 * settings are compiled ahead, and it finds them ready. The settings follow
 * getDepthMaterial() in three's WebGLShadowMap.
 */
function shadowCasters(scene: THREE.Object3D) {
  let lit = false
  scene.traverse((o) => {
    lit ||= (o as THREE.Light).isLight === true && o.castShadow
  })
  const seen = new Set<string>()
  const casters: THREE.Object3D[] = []
  if (lit)
    scene.traverse((o) => {
      const mesh = o as THREE.InstancedMesh
      if (!mesh.isMesh || !mesh.castShadow) return
      for (const m of [mesh.material].flat() as THREE.MeshStandardMaterial[]) {
        const alphaTest = m.alphaToCoverage ? 0.5 : m.alphaTest
        const side = m.shadowSide ?? SHADOW_SIDE[m.side]
        const own = mesh.customDepthMaterial
        const key = own
          ? own.uuid + !!mesh.isInstancedMesh
          : [side, alphaTest > 0, !!m.map, m.map?.channel, !!m.alphaMap, !!m.displacementMap, m.wireframe, !!mesh.isInstancedMesh, !!mesh.instanceColor, ...Object.keys(mesh.geometry.attributes)].join()
        if (seen.has(key)) continue
        seen.add(key)
        if (own) Object.assign(own, { side, alphaTest, map: m.map ?? null, alphaMap: m.alphaMap ?? null })
        const depth = own ?? new THREE.MeshDepthMaterial({ side, alphaTest, map: m.map ?? null, alphaMap: m.alphaMap ?? null, displacementMap: m.displacementMap ?? null, wireframe: m.wireframe ?? false })
        casters.push(Object.create(mesh, { material: { value: depth } }) as THREE.Object3D)
      }
    })
  // As much of a scene as compile() looks at. The second carries the lights but
  // is no Scene, since three draws shadows without the scene's fog and sky.
  type Visit = (o: THREE.Object3D) => void
  return [
    { traverse: (f: Visit) => casters.forEach(f), traverseVisible() {} },
    { traverseVisible: (f: Visit) => scene.traverseVisible(f) },
  ] as unknown as [THREE.Object3D, THREE.Scene]
}

interface Program {
  isReady(): boolean
  getUniforms(): unknown
  getAttributes(): unknown
}

/**
 * Everything the first frame would stop and wait for, done beforehand and never
 * for long at a time: every program the passes and their shadows need is handed
 * to the driver at once and waited for with a timer, then looked over the way
 * three does at first use, and the textures are uploaded one by one. After this
 * no program should be linked by rendering; `npm run check:browser` counts.
 */
export async function compileAhead(renderer: THREE.WebGLRenderer, passes: readonly Pass[]) {
  const quad = new THREE.PlaneGeometry(2, 2)
  const materials = new Set<THREE.Material>()
  for (const [what, camera, target] of passes) {
    const root = what instanceof THREE.Material ? new THREE.Mesh(quad, what) : what
    renderer.setRenderTarget(target)
    for (const m of renderer.compile(root, camera)) materials.add(m)
    if (!(what instanceof THREE.Material)) {
      const [casters, lights] = shadowCasters(what)
      renderer.compile(casters, camera, lights)
    }
    renderer.setRenderTarget(null)
    await breathe()
  }
  await programsReady(renderer)

  const done = new Set<THREE.Texture>()
  for (const m of materials) {
    const { uniforms = {} } = renderer.properties.get(m) as { uniforms?: Record<string, THREE.IUniform> }
    const maps = [...Object.values(m), ...Object.values(uniforms).flatMap((u) => u?.value)] as (THREE.Texture | undefined)[]
    for (const t of maps) {
      if (!t?.isTexture || t.isRenderTargetTexture || !t.image || t.version === 0 || done.has(t)) continue
      done.add(t)
      renderer.initTexture(t)
      await breathe()
    }
  }
  await gpuIdle(renderer)
}

/** Waits for every program linked so far, and has three look each one over now rather than in a frame. */
export async function programsReady(renderer: THREE.WebGLRenderer) {
  const programs = () => (renderer.info.programs ?? []) as unknown as Program[]
  const linked = async () => {
    while (!renderer.getContext().isContextLost() && !programs().every((p) => p.isReady())) await pause(8)
  }
  await meanwhile(linked())
  await gpuIdle(renderer)
  for (const p of [...programs()]) {
    p.getUniforms()
    p.getAttributes()
    await breathe()
  }
}
