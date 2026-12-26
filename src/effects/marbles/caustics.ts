import * as THREE from "three"
import load from "./caustics.bake.ts?baked"
import { CAUSTIC_HEIGHTS, CAUSTIC_RES } from "./sun"

function stack(data: Uint16Array) {
  const t = new THREE.DataArrayTexture(data, CAUSTIC_RES, CAUSTIC_RES, CAUSTIC_HEIGHTS.length)
  t.type = THREE.HalfFloatType
  t.format = THREE.RGBAFormat
  t.minFilter = THREE.LinearFilter
  t.magFilter = THREE.LinearFilter
  t.wrapS = THREE.ClampToEdgeWrapping
  t.wrapT = THREE.ClampToEdgeWrapping
  t.generateMipmaps = false
  t.needsUpdate = true
  return t
}

/** The light under a glass ball at each height, see `caustics.bake.ts`. `extent` holds each square's half sizes (x, z), in radii. */
export async function loadCaustics() {
  const { light, path, extent } = await load<{ light: Uint16Array; path: Uint16Array; extent: Float32Array }>()
  return { light: stack(light), path: stack(path), extent: CAUSTIC_HEIGHTS.map((_, i) => new THREE.Vector2().fromArray(extent, i * 2)) }
}
