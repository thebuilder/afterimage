import * as THREE from "three"

/**
 * three's soft shadow map takes five jittered taps, which leaves the edge of a
 * long straight shadow ragged. This swaps in an even grid of taps for one
 * material: `taps` a side, the light's own `shadow.radius` in texels apart (keep
 * it under two, or the steps show). It wraps whatever the material already does before compiling, so call
 * it last.
 */
export function softShadow<T extends THREE.Material>(mat: T, taps = 5): T {
  const inner = mat.onBeforeCompile
  const own = mat.customProgramCacheKey
  const key = inner.toString()
  mat.onBeforeCompile = (sh, renderer) => {
    inner.call(mat, sh, renderer)
    const mid = ((taps - 1) / 2).toFixed(1)
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <shadowmap_pars_fragment>",
      THREE.ShaderChunk.shadowmap_pars_fragment.replace(
        /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0[\s\S]*?\) \* 0\.2;/,
        `shadow = 0.0;
    for (int sy = 0; sy < ${taps}; sy++) for (int sx = 0; sx < ${taps}; sx++)
      shadow += texture(shadowMap, vec3(shadowCoord.xy + (vec2(float(sx), float(sy)) - ${mid}) * radius, shadowCoord.z));
    shadow *= ${(1 / (taps * taps)).toFixed(6)};`
      )
    )
  }
  mat.customProgramCacheKey = () => `soft${taps} ${own === THREE.Material.prototype.customProgramCacheKey ? key : own.call(mat)}`
  return mat
}
