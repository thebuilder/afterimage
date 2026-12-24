import { TEETH } from "./tune"

/**
 * Where everything stands. The cylinder's axle is the x axis, the comb comes in
 * level from +z, and the bedplate lies underneath.
 */
export const R = 2 // cylinder
export const HALF = 7.7 // half its length
export const PIN = 0.15 // how far a pin stands out
export const COMB_Y = 0.24 // top of the teeth
export const TIP_Z = R + 0.05
export const PITCH = 15 / TEETH.length
export const toothX = (i: number) => (i - (TEETH.length - 1) / 2) * PITCH
/** Low notes have long teeth. */
export const toothLen = (i: number) => 3.5 - 1.7 * Math.pow(i / (TEETH.length - 1), 0.8)
export const COMB_BACK = 6.9
export const BED_Y = -2.75
export const FLOOR_Y = -4.6
export const BACK_Z = -7.4
export const WHEEL_X = 8.75
export const WHEEL_R = 2.62
export const WHEEL_N = 84
export const PINION_N = 21
export const PINION_R = (WHEEL_R * PINION_N) / WHEEL_N
export const RATIO = WHEEL_N / PINION_N
const reach = WHEEL_R + PINION_R
export const CRANK = { x: 11.1, y: -0.24 * reach, z: Math.sqrt(1 - 0.24 * 0.24) * reach, r: 2.35 }
/** Angle at which a pin lets its tooth go, and how far before that it touches. */
export const RELEASE = 0.045
export const TOUCH = 0.085
