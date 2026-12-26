import * as THREE from "three"
import { breathe, meanwhile } from "@/lib/breathe"
import load from "./ground.bake.ts?baked"
import { D, NX, NZ, readGrid, W, type Stretch } from "./layout"

type Baked = Record<"h" | "near" | "open", Float32Array> & Record<Stretch, Uint16Array>

/** Runs of one kind of bed, as [from, to] in points. */
function runs(beds: Uint16Array, kind: number) {
  const out: [number, number][] = []
  let from = -1
  for (let i = 0; i <= beds.length; i++) {
    const on = i < beds.length && beds[i] === kind
    if (on && from < 0) from = i
    if (!on && from >= 0) {
      out.push([from, i - 1])
      from = -1
    }
  }
  return out
}

export interface Ground {
  height(x: number, z: number): number
  /** Distance to the nearest track lying on the ground. */
  track(x: number, z: number): number
  slope(x: number, z: number): number
  /** Stretches of track carried by one kind of bed, as [from, to] in the line's points. */
  runs(name: Stretch, kind: number): [number, number][]
  geometry: THREE.BufferGeometry
}

/** The land, from the heights `ground.bake.ts` worked out. */
export async function buildGround(): Promise<Ground> {
  const baked = await meanwhile(load<Baked>())
  const { h, near } = baked
  const height = (x: number, z: number) => readGrid(h, x, z)

  await breathe()
  const g = new THREE.PlaneGeometry(W, D, NX, NZ).rotateX(-Math.PI / 2)
  const p = g.attributes.position
  for (let k = 0; k < h.length; k++) p.setY(k, h[k])
  g.setAttribute("aOpen", new THREE.BufferAttribute(baked.open, 1))
  g.setAttribute("aNear", new THREE.BufferAttribute(near, 1))
  await breathe()
  g.computeVertexNormals()
  await breathe()
  return {
    height,
    track: (x, z) => readGrid(near, x, z),
    slope: (x, z) => Math.hypot(height(x + 0.15, z) - height(x - 0.15, z), height(x, z + 0.15) - height(x, z - 0.15)) / 0.3,
    runs: (name, kind) => runs(baked[name], kind),
    geometry: g,
  }
}
