import * as THREE from "three"

/** Toward the sun, over the level tray. The lean changes it by a few degrees at most. */
export const SUN_DIR = new THREE.Vector3(-0.3, 0.58, -0.76).normalize()

/** Ball centre heights above the floor, in radii: resting, then hopping. */
export const CAUSTIC_HEIGHTS = [1, 1.35, 1.8, 2.6, 4.4]
export const CAUSTIC_RES = 128
