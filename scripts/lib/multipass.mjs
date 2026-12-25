// The multi-pass effects, built the way the app builds them but from WGSL
// resolved under plain Node. Shared by the headless renderer and the OG card.
import path from "node:path"
import { resolveShader } from "@vgpu/wgsl/runtime"
import { root } from "./registry.mjs"

const load = async (p) => (await resolveShader({ entry: path.join(root, p) })).wgsl

/** `{ id: () => Promise<EffectInstance> }` for every multi-pass effect. */
export function multipassSpecs(gpu, tgt) {
  return {
    flux: async () => {
      const { createFlux } = await import(path.join(root, "src/effects/flux/pipeline.ts"))
      const src = {
        trace: await load("src/effects/flux/trace.wgsl"),
        thread: await load("src/effects/flux/thread.wgsl"),
        present: await load("src/effects/flux/present.wgsl"),
      }
      return createFlux({ gpu, target: tgt, quality: 1 }, src)
    },
    ink: async () => {
      const { createInk } = await import(path.join(root, "src/effects/ink/pipeline.ts"))
      return createInk({ gpu, target: tgt, quality: 1 }, {
        flow: await load("src/effects/ink/flow.wgsl"),
        divergence: await load("src/effects/ink/divergence.wgsl"),
        pressure: await load("src/effects/ink/pressure.wgsl"),
        project: await load("src/effects/ink/project.wgsl"),
        dye: await load("src/effects/ink/dye.wgsl"),
        present: await load("src/effects/ink/present.wgsl"),
      })
    },
    boids: async () => {
      const { createBoids } = await import(path.join(root, "src/effects/boids/pipeline.ts"))
      return createBoids({ gpu, target: tgt, quality: 1 }, {
        flock: await load("src/effects/boids/flock.wgsl"),
        draw: await load("src/effects/boids/draw.wgsl"),
        present: await load("src/effects/boids/present.wgsl"),
      }, { count: 700 })
    },
    lattice: async () => {
      const { createLattice } = await import(path.join(root, "src/effects/lattice/pipeline.ts"))
      return createLattice({ gpu, target: tgt, quality: 1 }, {
        mesh: await load("src/effects/lattice/mesh.wgsl"),
        core: await load("src/effects/lattice/core.wgsl"),
        shadow: await load("src/effects/lattice/shadow.wgsl"),
        glow: await load("src/effects/lattice/glow.wgsl"),
        present: await load("src/effects/lattice/present.wgsl"),
      })
    },
    misted: async () => {
      const { createMisted } = await import(path.join(root, "src/effects/misted/pipeline.ts"))
      return createMisted({ gpu, target: tgt, quality: 1 }, {
        street: await load("src/effects/misted/street.wgsl"),
        blur: await load("src/effects/misted/blur.wgsl"),
        step: await load("src/effects/misted/step.wgsl"),
        present: await load("src/effects/misted/present.wgsl"),
      })
    },
    chladni: async () => {
      const { createChladni } = await import(path.join(root, "src/effects/chladni/pipeline.ts"))
      return createChladni({ gpu, target: tgt, quality: 1 }, {
        step: await load("src/effects/chladni/step.wgsl"),
        present: await load("src/effects/chladni/present.wgsl"),
      })
    },
    thermo: async () => {
      const { createThermo } = await import(path.join(root, "src/effects/thermo/pipeline.ts"))
      return createThermo({ gpu, target: tgt, quality: 1 }, {
        step: await load("src/effects/thermo/step.wgsl"),
        present: await load("src/effects/thermo/present.wgsl"),
      })
    },
    harmonograph: async () => {
      const { createHarmonograph } = await import(path.join(root, "src/effects/harmonograph/pipeline.ts"))
      return createHarmonograph({ gpu, target: tgt, quality: 1 }, {
        draw: await load("src/effects/harmonograph/draw.wgsl"),
        present: await load("src/effects/harmonograph/present.wgsl"),
      })
    },
    ferro: async () => {
      const { createFerro } = await import(path.join(root, "src/effects/ferro/pipeline.ts"))
      return createFerro({ gpu, target: tgt, quality: 1 }, await load("src/effects/ferro/ferro.wgsl"))
    },
    snow: async () => {
      const { createSnow } = await import(path.join(root, "src/effects/snow/pipeline.ts"))
      return createSnow({ gpu, target: tgt, quality: 1 }, { snow: await load("src/effects/snow/snow.wgsl"), shade: await load("src/effects/snow/shade.wgsl"), scene: await load("src/effects/snow/scene.wgsl") })
    },
    vinyl: async () => {
      const { createVinyl } = await import(path.join(root, "src/effects/vinyl/pipeline.ts"))
      return createVinyl({ gpu, target: tgt, quality: 1 }, { deck: await load("src/effects/vinyl/deck.wgsl") })
    },
    cradle: async () => {
      const { createCradle } = await import(path.join(root, "src/effects/cradle/pipeline.ts"))
      return createCradle({ gpu, target: tgt, quality: 1 }, { scene: await load("src/effects/cradle/scene.wgsl") })
    },
    mobile: async () => {
      const { createMobile } = await import(path.join(root, "src/effects/mobile/pipeline.ts"))
      return createMobile({ gpu, target: tgt, quality: 1 }, { scene: await load("src/effects/mobile/scene.wgsl") })
    },
    lancet: async () => {
      const { createLancet } = await import(path.join(root, "src/effects/lancet/pipeline.ts"))
      return createLancet({ gpu, target: tgt, quality: 1 }, {
        scene: await load("src/effects/lancet/scene.wgsl"),
        bake: await load("src/effects/lancet/bake.wgsl"),
        soften: await load("src/effects/lancet/soften.wgsl"),
      })
    },
    swell: async () => {
      const { createSwell } = await import(path.join(root, "src/effects/swell/pipeline.ts"))
      return createSwell({ gpu, target: tgt, quality: 1 }, { scene: await load("src/effects/swell/scene.wgsl") })
    },
    penrose: async () => {
      const { createPenrose } = await import(path.join(root, "src/effects/penrose/pipeline.ts"))
      return createPenrose({ gpu, target: tgt, quality: 1 }, { scene: await load("src/effects/penrose/scene.wgsl") })
    },
    isobar: async () => {
      const { createIsobar } = await import(path.join(root, "src/effects/isobar/pipeline.ts"))
      return createIsobar({ gpu, target: tgt, quality: 1 }, { ground: await load("src/effects/isobar/ground.wgsl"), clouds: await load("src/effects/isobar/clouds.wgsl"), scene: await load("src/effects/isobar/scene.wgsl") })
    },
    glyph: async () => {
      const { createGlyph } = await import(path.join(root, "src/effects/glyph/pipeline.ts"))
      return createGlyph({ gpu, target: tgt, quality: 1 }, { board: await load("src/effects/glyph/board.wgsl"), scene: await load("src/effects/glyph/scene.wgsl") })
    },
    papercut: async () => {
      const { createPapercut } = await import(path.join(root, "src/effects/papercut/pipeline.ts"))
      return createPapercut({ gpu, target: tgt, quality: 1 }, { scene: await load("src/effects/papercut/scene.wgsl") })
    },
    rondo: async () => {
      const { createRondo } = await import(path.join(root, "src/effects/rondo/pipeline.ts"))
      return createRondo({ gpu, target: tgt, quality: 1 }, { scene: await load("src/effects/rondo/scene.wgsl") })
    },
    perihelion: async () => {
      const { createPerihelion } = await import(path.join(root, "src/effects/perihelion/pipeline.ts"))
      return createPerihelion({ gpu, target: tgt, quality: 1 }, {
        draw: await load("src/effects/perihelion/draw.wgsl"), sky: await load("src/effects/perihelion/sky.wgsl"),
        present: await load("src/effects/perihelion/present.wgsl"),
      })
    },
    vanish: async () => {
      const { createVanish } = await import(path.join(root, "src/effects/vanish/pipeline.ts"))
      return createVanish({ gpu, target: tgt, quality: 1 }, { scene: await load("src/effects/vanish/scene.wgsl") })
    },
    lathe: async () => {
      const { createLathe } = await import(path.join(root, "src/effects/lathe/pipeline.ts"))
      return createLathe({ gpu, target: tgt, quality: 1 }, { scene: await load("src/effects/lathe/scene.wgsl") })
    },
    decoupe: async () => {
      const { createDecoupe } = await import(path.join(root, "src/effects/decoupe/pipeline.ts"))
      return createDecoupe({ gpu, target: tgt, quality: 1 }, { scene: await load("src/effects/decoupe/scene.wgsl") })
    },
    quarter: async () => {
      const { createQuarter } = await import(path.join(root, "src/effects/quarter/pipeline.ts"))
      return createQuarter({ gpu, target: tgt, quality: 1 }, { scene: await load("src/effects/quarter/scene.wgsl") })
    },
    whirl: async () => {
      const { createWhirl } = await import(path.join(root, "src/effects/whirl/pipeline.ts"))
      return createWhirl({ gpu, target: tgt, quality: 1 }, { scene: await load("src/effects/whirl/scene.wgsl") })
    },
    koi: async () => {
      const { createKoi } = await import(path.join(root, "src/effects/koi/pipeline.ts"))
      return createKoi({ gpu, target: tgt, quality: 1 }, { water: await load("src/effects/koi/water.wgsl"), pond: await load("src/effects/koi/pond.wgsl") })
    },
    focus: async () => {
      const { createFocus } = await import(path.join(root, "src/effects/focus/pipeline.ts"))
      return createFocus({ gpu, target: tgt, quality: 1 }, { still: await load("src/effects/focus/still.wgsl"), lens: await load("src/effects/focus/lens.wgsl"), glow: await load("src/effects/focus/glow.wgsl") })
    },
    ebru: async () => {
      const { createEbru } = await import(path.join(root, "src/effects/ebru/pipeline.ts"))
      return createEbru({ gpu, target: tgt, quality: 1 }, { marble: await load("src/effects/ebru/marble.wgsl"), present: await load("src/effects/ebru/present.wgsl") })
    },
    lanterns: async () => {
      const { createLanterns } = await import(path.join(root, "src/effects/lanterns/pipeline.ts"))
      return createLanterns({ gpu, target: tgt, quality: 1 }, await load("src/effects/lanterns/lanterns.wgsl"))
    },
    enso: async () => {
      const { createEnso } = await import(path.join(root, "src/effects/enso/pipeline.ts"))
      return createEnso({ gpu, target: tgt, quality: 1 }, { ink: await load("src/effects/enso/ink.wgsl"), present: await load("src/effects/enso/present.wgsl") })
    },
    calibre: async () => {
      const { createCalibre } = await import(path.join(root, "src/effects/calibre/pipeline.ts"))
      return createCalibre({ gpu, target: tgt, quality: 1 }, await load("src/effects/calibre/calibre.wgsl"))
    },
    kintsugi: async () => {
      const { createKintsugi } = await import(path.join(root, "src/effects/kintsugi/pipeline.ts"))
      return createKintsugi({ gpu, target: tgt, quality: 1 }, {
        flow: await load("src/effects/kintsugi/flow.wgsl"),
        present: await load("src/effects/kintsugi/present.wgsl"),
      })
    },
    noctiluca: async () => {
      const { createNoctiluca } = await import(path.join(root, "src/effects/noctiluca/pipeline.ts"))
      return createNoctiluca({ gpu, target: tgt, quality: 1 }, {
        sim: await load("src/effects/noctiluca/sim.wgsl"),
        crests: await load("src/effects/noctiluca/crests.wgsl"),
        present: await load("src/effects/noctiluca/present.wgsl"),
      })
    },
    meadow: async () => {
      const { createMeadow } = await import(path.join(root, "src/effects/meadow/pipeline.ts"))
      return createMeadow({ gpu, target: tgt, quality: 1 }, {
        spring: await load("src/effects/meadow/spring.wgsl"),
        present: await load("src/effects/meadow/present.wgsl"),
      })
    },
    vigil: async () => {
      const { createVigil } = await import(path.join(root, "src/effects/vigil/pipeline.ts"))
      return createVigil({ gpu, target: tgt, quality: 1 }, await load("src/effects/vigil/vigil.wgsl"))
    },
    survey: async () => {
      const { createSurvey } = await import(path.join(root, "src/effects/survey/pipeline.ts"))
      return createSurvey({ gpu, target: tgt, quality: 1 }, {
        sculpt: await load("src/effects/survey/sculpt.wgsl"),
        present: await load("src/effects/survey/present.wgsl"),
      })
    },
    lido: async () => {
      const { createLido } = await import(path.join(root, "src/effects/lido/pipeline.ts"))
      return createLido({ gpu, target: tgt, quality: 1 }, {
        sim: await load("src/effects/lido/sim.wgsl"),
        surface: await load("src/effects/lido/surface.wgsl"),
        light: await load("src/effects/lido/light.wgsl"),
        present: await load("src/effects/lido/present.wgsl"),
      })
    },
    moire: async () => {
      const { createMoire } = await import(path.join(root, "src/effects/moire/pipeline.ts"))
      return createMoire({ gpu, target: tgt, quality: 1 }, await load("src/effects/moire/moire.wgsl"))
    },
    raking: async () => {
      const { createRaking } = await import(path.join(root, "src/effects/raking/pipeline.ts"))
      return createRaking({ gpu, target: tgt, quality: 1 }, {
        bed: await load("src/effects/raking/bed.wgsl"),
        garden: await load("src/effects/raking/garden.wgsl"),
      })
    },
    reaction: async () => {
      const { createReaction } = await import(path.join(root, "src/effects/reaction/pipeline.ts"))
      const src = {
        seed: await load("src/effects/reaction/seed.wgsl"),
        step: await load("src/effects/reaction/step.wgsl"),
        present: await load("src/effects/reaction/present.wgsl"),
      }
      return createReaction({ gpu, target: tgt, quality: 1 }, src)
    },
  }
}
