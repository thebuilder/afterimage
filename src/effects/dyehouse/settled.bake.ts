import * as THREE from "three"
import type { Bake } from "@/lib/baked"
import { C, type Cloth, draught, hang, SETTLED_S, type Wind } from "./cloth"

/** Let the cloth hang in the draught until it has found its folds. */
export default function settle(): Record<string, Bake> {
  const cloths: Cloth[] = hang()
  const still = { p: new THREE.Vector3(), v: new THREE.Vector3(), k: 0 }
  const wind: Wind = (x, y, _z, t, out) => draught(x, y, t, 1, out)
  const steps = Math.round(SETTLED_S * 60)
  for (let i = 1; i <= steps; i++)
    for (const c of cloths) {
      c.step(1 / 60, i / 60, wind, still)
      c.solve(7)
      c.updateNormals()
    }
  const all = (one: (c: Cloth) => Float32Array) => Float32Array.from(cloths.flatMap((c) => [...one(c)]))
  return {
    pos: { data: all((c) => c.pos), stride: 3, row: C },
    // How far each point went in its last step.
    move: { data: all((c) => c.pos.map((v, i) => v - c.prev[i])), bits: 12, stride: 3, row: C },
  }
}
