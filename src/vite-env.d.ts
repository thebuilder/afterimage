/// <reference types="vite/client" />

declare module "*.wgsl" {
  const shader: import("@vgpu/wgsl").ShaderSource
  export default shader
}

/** The answer of a `*.bake.ts` module, worked out at build time. */
declare module "*.bake.ts?baked" {
  const load: <T extends Record<string, Float32Array | Uint16Array>>() => Promise<T>
  export default load
}
