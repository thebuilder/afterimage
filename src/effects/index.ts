import type { Control, HeroEffect, Wgsl } from "./types"
import { fullscreen } from "./fullscreen"

import auroraWgsl from "@/shaders/aurora.wgsl"
import chromeWgsl from "@/shaders/chrome.wgsl"
import arcsWgsl from "@/shaders/arcs.wgsl"
import blackholeWgsl from "@/shaders/blackhole.wgsl"
import silkWgsl from "@/shaders/silk.wgsl"
import prismWgsl from "@/shaders/prism.wgsl"
import truchetWgsl from "@/shaders/truchet.wgsl"
import oceanWgsl from "@/shaders/ocean.wgsl"
import harborWgsl from "@/shaders/harbor.wgsl"
import overprintWgsl from "@/shaders/overprint.wgsl"
import letterlightWgsl from "@/shaders/letterlight.wgsl"
import windwallWgsl from "@/shaders/windwall.wgsl"

import { createFlux } from "./flux/pipeline"
import fluxTrace from "./flux/trace.wgsl"
import fluxThread from "./flux/thread.wgsl"
import fluxPresent from "./flux/present.wgsl"

import { createReaction } from "./reaction/pipeline"
import reactionSeed from "./reaction/seed.wgsl"
import reactionStep from "./reaction/step.wgsl"
import reactionPresent from "./reaction/present.wgsl"

import { createInk } from "./ink/pipeline"
import inkFlow from "./ink/flow.wgsl"
import inkDivergence from "./ink/divergence.wgsl"
import inkPressure from "./ink/pressure.wgsl"
import inkProject from "./ink/project.wgsl"
import inkDye from "./ink/dye.wgsl"
import inkPresent from "./ink/present.wgsl"

import { createBoids } from "./boids/pipeline"
import boidsFlock from "./boids/flock.wgsl"
import boidsDraw from "./boids/draw.wgsl"
import boidsPresent from "./boids/present.wgsl"

import { createLattice } from "./lattice/pipeline"
import latticeCore from "./lattice/core.wgsl"
import latticeMesh from "./lattice/mesh.wgsl"
import latticeGlow from "./lattice/glow.wgsl"
import latticePresent from "./lattice/present.wgsl"
import latticeShadow from "./lattice/shadow.wgsl"

import { createMisted } from "./misted/pipeline"
import mistedStreet from "./misted/street.wgsl"
import mistedBlur from "./misted/blur.wgsl"
import mistedStep from "./misted/step.wgsl"
import mistedPresent from "./misted/present.wgsl"

import { createRaking } from "./raking/pipeline"
import rakingBed from "./raking/bed.wgsl"
import rakingGarden from "./raking/garden.wgsl"

import { createFerro } from "./ferro/pipeline"
import ferroWgsl from "./ferro/ferro.wgsl"

import { createChladni } from "./chladni/pipeline"
import chladniStep from "./chladni/step.wgsl"
import chladniPresent from "./chladni/present.wgsl"

import { createThermo } from "./thermo/pipeline"
import thermoStep from "./thermo/step.wgsl"
import thermoPresent from "./thermo/present.wgsl"

import { createHarmonograph } from "./harmonograph/pipeline"
import harmonographDraw from "./harmonograph/draw.wgsl"
import harmonographPresent from "./harmonograph/present.wgsl"

import { createMoire } from "./moire/pipeline"
import moireWgsl from "./moire/moire.wgsl"

import { createLido } from "./lido/pipeline"
import lidoSim from "./lido/sim.wgsl"
import lidoSurface from "./lido/surface.wgsl"
import lidoLight from "./lido/light.wgsl"
import lidoPresent from "./lido/present.wgsl"

import { createSurvey } from "./survey/pipeline"
import surveySculpt from "./survey/sculpt.wgsl"
import surveyPresent from "./survey/present.wgsl"

import { createVigil } from "./vigil/pipeline"
import vigilWgsl from "./vigil/vigil.wgsl"

import { createMeadow } from "./meadow/pipeline"
import meadowSpring from "./meadow/spring.wgsl"
import meadowPresent from "./meadow/present.wgsl"
import { createNoctiluca } from "./noctiluca/pipeline"
import noctilucaSim from "./noctiluca/sim.wgsl"
import noctilucaCrests from "./noctiluca/crests.wgsl"
import noctilucaPresent from "./noctiluca/present.wgsl"
import { createKintsugi } from "./kintsugi/pipeline"
import kintsugiFlow from "./kintsugi/flow.wgsl"
import kintsugiPresent from "./kintsugi/present.wgsl"
import { createCalibre } from "./calibre/pipeline"
import calibreWgsl from "./calibre/calibre.wgsl"
import { createEnso } from "./enso/pipeline"
import ensoInk from "./enso/ink.wgsl"
import ensoPresent from "./enso/present.wgsl"
import { createLanterns } from "./lanterns/pipeline"
import lanternsWgsl from "./lanterns/lanterns.wgsl"
import { createEbru } from "./ebru/pipeline"
import ebruMarble from "./ebru/marble.wgsl"
import ebruPresent from "./ebru/present.wgsl"
import { createFocus } from "./focus/pipeline"
import focusGlow from "./focus/glow.wgsl"
import focusLens from "./focus/lens.wgsl"
import focusStill from "./focus/still.wgsl"
import { createVinyl } from "./vinyl/pipeline"
import vinylDeck from "./vinyl/deck.wgsl"
import { createSnow } from "./snow/pipeline"
import snowScene from "./snow/scene.wgsl"
import snowShade from "./snow/shade.wgsl"
import snowSnow from "./snow/snow.wgsl"
import { createCradle } from "./cradle/pipeline"
import cradleScene from "./cradle/scene.wgsl"
import { createMobile } from "./mobile/pipeline"
import mobileScene from "./mobile/scene.wgsl"
import { createLancet } from "./lancet/pipeline"
import lancetBake from "./lancet/bake.wgsl"
import lancetScene from "./lancet/scene.wgsl"
import lancetSoften from "./lancet/soften.wgsl"
import { createSwell } from "./swell/pipeline"
import swellScene from "./swell/scene.wgsl"
import { createPenrose } from "./penrose/pipeline"
import penroseScene from "./penrose/scene.wgsl"
import { createIsobar } from "./isobar/pipeline"
import isobarClouds from "./isobar/clouds.wgsl"
import isobarGround from "./isobar/ground.wgsl"
import isobarScene from "./isobar/scene.wgsl"
import { createGlyph } from "./glyph/pipeline"
import glyphBoard from "./glyph/board.wgsl"
import glyphScene from "./glyph/scene.wgsl"
import { createPapercut } from "./papercut/pipeline"
import papercutScene from "./papercut/scene.wgsl"
import { createRondo } from "./rondo/pipeline"
import rondoScene from "./rondo/scene.wgsl"
import { createPerihelion } from "./perihelion/pipeline"
import perihelionDraw from "./perihelion/draw.wgsl"
import perihelionSky from "./perihelion/sky.wgsl"
import perihelionPresent from "./perihelion/present.wgsl"
import { createVanish } from "./vanish/pipeline"
import vanishScene from "./vanish/scene.wgsl"
import { createLathe } from "./lathe/pipeline"
import latheScene from "./lathe/scene.wgsl"
import { createDecoupe } from "./decoupe/pipeline"
import decoupeScene from "./decoupe/scene.wgsl"
import { createQuarter } from "./quarter/pipeline"
import quarterScene from "./quarter/scene.wgsl"
import { createWhirl } from "./whirl/pipeline"
import whirlScene from "./whirl/scene.wgsl"

import { threeEffect } from "./three/bridge"
import threeBlit from "./three/blit.wgsl"

/** Terse control literal. `key` has to match the WGSL `Params` member for single-pass effects. */
const ctl = (
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  value: number
): Control => ({ key, label, min, max, step, value })

/**
 * A single-pass entry carries its shader instead of a `create`; the adapter is
 * added below. Multi-pass entries build their own pipeline and bring their own.
 */
type SinglePass = Omit<HeroEffect, "create"> & {
  readonly wgsl: Wgsl
  /** Draw at this fraction of the surface, on top of whatever `quality` asks for. */
  readonly renderScale?: number
  /** Filter hard edges in a second pass. For marched shapes with crisp outlines. */
  readonly smooth?: boolean
}
type Entry = HeroEffect | SinglePass

const ENTRIES: readonly Entry[] = [
  {
    id: "flux",
    name: "Flux Field",
    category: "Particles",
    tagline: "Seven thousand silk threads laid along an invisible current.",
    summary:
      "Seven thousand silk threads follow a current that keeps turning. Move to comb them your way, press and hold to wind a whirlpool.",
    techniques: [
      "streamline tracing",
      "curl noise",
      "instanced strips from storage",
      "anisotropic silk highlight",
      "height-buffer shadows",
    ],
    source: "src/effects/flux",
    accent: "#ff9a5c",
    controls: [
      ctl("flow", "Current", 0, 2.5, 0.01, 1),
      ctl("persistence", "Length", 0.4, 1.6, 0.01, 1),
      ctl("exposure", "Sheen", 0, 2.5, 0.01, 1),
    ],
    create: (setup) =>
createFlux(setup, { trace: fluxTrace, thread: fluxThread, present: fluxPresent }),
  },
  {
    id: "blackhole",
    wgsl: blackholeWgsl,
    // 180 geodesic steps per pixel is the heaviest pass here. The disk and the
    // lensing are soft-edged, so a 0.75 render upscaled loses nothing visible.
    renderScale: 0.75,
    name: "Event Horizon",
    category: "Space",
    tagline: "Light bends around a black hole and its burning disk.",
    summary:
      "Light bends around a black hole, so you see the far side of its disk. Move to lean the view, press to drop in a cloud of gas.",
    techniques: ["ray integration", "gravitational lensing", "relativistic beaming", "shearing gas noise"],
    source: "src/shaders/blackhole.wgsl",
    accent: "#ffbc57",
    controls: [
      ctl("disk", "Disk", 0.2, 2.0, 0.01, 1),
      ctl("spin", "Orbit", 0, 4, 0.01, 1),
      ctl("tilt", "Tilt", 0, 1, 0.01, 0.38),
    ],
  },
  {
    id: "ocean",
    wgsl: oceanWgsl,
    name: "Deep Water",
    category: "Water",
    tagline: "A restless ocean catches the last light of the day.",
    summary:
      "Waves cross under a sky with the sun almost down. Move to look around, hold to call up a heavier swell.",
    techniques: [
      "heightfield ray solve",
      "exponential sine waves",
      "Fresnel sky reflection",
      "light through crests",
    ],
    source: "src/shaders/ocean.wgsl",
    accent: "#f3a56b",
    controls: [
      ctl("swell", "Swell", 0.2, 2.2, 0.01, 1),
      ctl("wind", "Chop", 0, 2.5, 0.01, 1),
      ctl("sun", "Sun height", 0, 1, 0.01, 0.35),
    ],
  },
  {
    id: "reaction",
    name: "Membrane",
    category: "Simulation",
    tagline: "A brain coral grows its maze under moving water.",
    summary:
      "A brain coral grows its maze under moving water. Move and it draws back from your hand, press to graze it bare.",
    techniques: [
      "reaction-diffusion",
      "ping-pong targets",
      "bicubic height field",
      "short shadow march",
      "procedural caustics",
    ],
    source: "src/effects/reaction",
    accent: "#ff8f6b",
    controls: [
      ctl("feed", "Feed", 0.02, 0.06, 0.0005, 0.0367),
      ctl("kill", "Kill", 0.045, 0.07, 0.0005, 0.0605),
      ctl("relief", "Relief", 0.3, 2, 0.01, 1),
    ],
    create: (setup) =>
      createReaction(setup, {
        seed: reactionSeed,
        step: reactionStep,
        present: reactionPresent,
      }),
  },
  {
    id: "ink",
    touch: "drag",
    name: "Ink",
    category: "Fluid",
    tagline: "Drops of ink bloom, fold and thin out in clear water.",
    summary:
      "Three inks fold and thin out in a tray of lit water. Drag to push the water and leave ink behind your hand, press for more.",
    techniques: [
      "semi-Lagrangian advection",
      "pressure projection",
      "vorticity confinement",
      "absorption colour",
      "split grids",
    ],
    source: "src/effects/ink",
    accent: "#8f9bff",
    controls: [
      ctl("swirl", "Vorticity", 0, 3, 0.01, 1),
      ctl("dissipation", "Dissipation", 0.05, 2, 0.01, 0.35),
      ctl("dye", "Dye", 0, 2.5, 0.01, 1),
    ],
    create: (setup) => createInk(setup, {
        flow: inkFlow,
        divergence: inkDivergence,
        pressure: inkPressure,
        project: inkProject,
        dye: inkDye,
        present: inkPresent,
      }),
  },
  {
    id: "lattice",
    name: "Lattice",
    category: "Geometry",
    tagline: "A ceramic shell of 1,280 plates over a burning core.",
    summary:
      "Every plate of this ceramic shell rides in and out over a burning core. Move to pry it open, press to send a ring of plates round the ball.",
    techniques: [
      "custom geometry",
      "vertex displacement",
      "shadow mapping",
      "screen-space normals",
      "multisampling",
    ],
    source: "src/effects/lattice",
    accent: "#ff9f5e",
    controls: [
      ctl("morph", "Displace", 0, 0.7, 0.01, 0.26),
      ctl("facets", "Facets", 2, 20, 0.5, 7),
      ctl("spin", "Spin", 0, 4, 0.01, 1),
    ],
    create: (setup) => createLattice(setup, { mesh: latticeMesh, core: latticeCore, shadow: latticeShadow, glow: latticeGlow, present: latticePresent }),
  },
  {
    id: "boids",
    name: "Murmuration",
    category: "Flocking",
    tagline: "Twenty thousand starlings turn over a marsh at dusk.",
    summary:
      "Each bird follows only its neighbours. Your pointer is a falcon: fly it at the flock to split it, press to stoop.",
    techniques: [
      "compute shader",
      "3D flocking",
      "excitable alarm wave",
      "instancing from storage",
      "planar reflection",
    ],
    source: "src/effects/boids",
    accent: "#ffb08a",
    controls: [
      ctl("cohesion", "Cohesion", 0, 2.5, 0.01, 1),
      ctl("separation", "Separation", 0, 2.5, 0.01, 1),
      ctl("speed", "Speed", 0.3, 2.5, 0.01, 1),
    ],
    create: (setup) =>
      createBoids(setup, { flock: boidsFlock, draw: boidsDraw, present: boidsPresent }),
  },
  {
    id: "chrome",
    wgsl: chromeWgsl,
    renderScale: 0.95,
    smooth: true,
    name: "Liquid Chrome",
    category: "Material",
    tagline: "Liquid metal climbs out of its own mirror and falls back.",
    summary:
      "Droplets of liquid metal rise from a mirror and sink back in. Move to draw the metal up, press to strike the pool.",
    techniques: ["signed distance fields", "smooth minimum", "positioned area lights", "fresnel"],
    source: "src/shaders/chrome.wgsl",
    accent: "#f09a7c",
    controls: [
      ctl("melt", "Melt", 0, 1, 0.01, 0.47),
      ctl("spin", "Spin", 0, 3, 0.01, 1),
      ctl("exposure", "Exposure", 0.3, 2, 0.01, 1),
    ],
  },
  {
    id: "prism",
    wgsl: prismWgsl,
    name: "Prism",
    category: "Glass",
    tagline: "Cut stones of dichroic glass throw their colours on a white table.",
    summary:
      "Light goes in at the top of each glass stone and comes out split into colours. Move to tip the stones, press to push them outward.",
    techniques: [
      "Voronoi borders",
      "thin-film dichroism",
      "total internal reflection",
      "spectral refraction",
      "coloured shadows",
    ],
    source: "src/shaders/prism.wgsl",
    accent: "#c4b5ff",
    smooth: true,
    controls: [
      ctl("shards", "Shards", 2, 18, 0.1, 8.5),
      ctl("refraction", "Refraction", 0, 1, 0.01, 0.35),
      ctl("chroma", "Dispersion", 0, 3, 0.01, 1),
    ],
  },
  {
    id: "aurora",
    wgsl: auroraWgsl,
    renderScale: 0.9,
    smooth: true,
    name: "Aurora Veil",
    category: "Light",
    tagline: "Curtains of light burn over snow peaks and a still lake.",
    summary:
      "Curtains of light burn over snow peaks and a still lake. Move to stir them, hold to set off a storm.",
    techniques: [
      "volumetric emission",
      "folded domain",
      "ridged terrain march",
      "ordered jitter",
      "planar reflection",
    ],
    source: "src/shaders/aurora.wgsl",
    accent: "#86fadd",
    controls: [
      ctl("brightness", "Brightness", 0.2, 2.2, 0.01, 1),
      ctl("drift", "Drift", 0.1, 3, 0.01, 1),
      ctl("fringe", "Fringe", 0, 1, 0.01, 0.5),
    ],
  },
  {
    id: "silk",
    wgsl: silkWgsl,
    name: "Iridescent Silk",
    category: "Fabric",
    tagline: "A sheet of shot silk gathers and shifts colour in the light.",
    summary:
      "Several dyes are woven into one cloth, and the angle decides which you see. Move to draw the folds along, hold to wind them round your finger.",
    techniques: [
      "pleated height field",
      "anisotropic highlight",
      "angle-driven colour",
      "band anti-aliasing",
    ],
    source: "src/shaders/silk.wgsl",
    accent: "#c4b5ff",
    controls: [
      ctl("folds", "Fold scale", 0.8, 5, 0.01, 2.1),
      ctl("film", "Film", 0.3, 3, 0.01, 1),
      ctl("sheen", "Sheen", 0.2, 2, 0.01, 1),
    ],
  },
  {
    id: "arcs",
    wgsl: arcsWgsl,
    renderScale: 0.85,
    smooth: true,
    name: "Tesla Arc",
    category: "Electricity",
    tagline: "A Tesla coil strikes in a dark, wet power hall.",
    summary:
      "A Tesla coil strikes in a dark, wet power hall. Reach out and a bolt comes to your hand, hold to call three.",
    techniques: ["kinked noise paths", "sphere tracing", "moving light sources", "planar reflection"],
    source: "src/shaders/arcs.wgsl",
    accent: "#8dbdf5",
    controls: [
      ctl("energy", "Energy", 0.2, 2.2, 0.01, 1),
      ctl("chaos", "Chaos", 0, 2.5, 0.01, 1),
      ctl("beat", "Fire rate", 0.2, 4, 0.01, 1.15),
    ],
  },
  {
    id: "truchet",
    wgsl: truchetWgsl,
    smooth: true,
    name: "Truchet",
    category: "Circuit",
    tagline: "Current runs through a maze of glass tube.",
    summary:
      "Current runs through a random maze of glass tube. Move to feed the gas near your hand, press to send a charge through it.",
    techniques: ["Truchet tiles", "arc-length parametrisation", "slab-bounded march", "planar reflection"],
    source: "src/shaders/truchet.wgsl",
    accent: "#7fb4ff",
    controls: [
      ctl("scale", "Tile scale", 3, 20, 0.1, 9),
      ctl("flow", "Flow", 0, 4, 0.01, 1.4),
      ctl("glow", "Charge", 0, 2.5, 0.01, 1),
    ],
  },
  {
    id: "harbor",
    name: "Lowlight Harbor",
    published: "2026-11-02",
    wgsl: harborWgsl,
    category: "Pixel art",
    tagline: "A harbour town at dusk in sixteen colours, its lighthouse turning over the water.",
    summary:
      "A pixel-art harbour town at dusk, mirrored in the swell. Tap the water to drop a stone, or the sky for a shooting star.",
    techniques: [
      "pixel quantisation",
      "Bayer ordered dither",
      "indexed palette swap",
      "procedural architecture",
      "planar reflection",
      "gully-lit ridgelines",
    ],
    source: "src/shaders/harbor.wgsl",
    accent: "#ffdf7a",
    controls: [
      ctl("palette", "Palette", 0, 2, 0.01, 0),
      ctl("rows", "Resolution", 90, 360, 1, 225),
      ctl("beam", "Lamp", 0, 1.6, 0.01, 1),
    ],
  },
  {
    id: "overprint",
    name: "Overprint",
    published: "2026-11-03",
    wgsl: overprintWgsl,
    category: "Print",
    tagline: "A three-ink risograph sunset, slipping out of register under your hand.",
    summary:
      "A three-ink risograph sunset, made only of dots. Move the loupe to read them up close, press to knock the plates apart.",
    techniques: [
      "AM halftone screening",
      "cosine spot function",
      "subtractive ink mixing",
      "plate misregistration",
      "magnifier remap",
    ],
    source: "src/shaders/overprint.wgsl",
    accent: "#fc5490",
    controls: [
      ctl("screen", "Screen", 0.4, 2.2, 0.01, 1),
      ctl("slip", "Register", 0, 4, 0.01, 1),
      ctl("gain", "Ink", 0.5, 1.8, 0.01, 1),
    ],
  },
  {
    id: "letterlight",
    name: "Letterlight",
    published: "2026-11-03",
    wgsl: letterlightWgsl,
    category: "Type",
    tagline: "A marble head set entirely in letters, relit by the lamp in your hand.",
    summary:
      "A marble bust drawn only in letters, heavy in the light and thin in the shade. Move to carry the lamp, press to reset the type.",
    techniques: [
      "ASCII shading",
      "coverage-sorted glyph ramp",
      "bit-packed bitmap font",
      "sphere tracing",
      "soft shadows",
      "bounding-sphere culling",
    ],
    source: "src/shaders/letterlight.wgsl",
    accent: "#e8c79a",
    controls: [
      ctl("size", "Type size", 48, 150, 1, 112),
      ctl("lamp", "Lamp", 0.4, 1.8, 0.01, 1),
      ctl("spin", "Spin", 0, 3, 0.01, 1),
    ],
  },
  {
    id: "windwall",
    name: "Windwall",
    published: "2026-11-04",
    wgsl: windwallWgsl,
    category: "Kinetic",
    tagline: "A tower hung with thousands of mirrors, each on a hinge, holding the sunset and letting go of it.",
    summary:
      "A tower clad in hinged mirrors that hold the last of the sunset. Move and they lift like wind has caught them.",
    techniques: [
      "cell traversal",
      "ray and plate intersection",
      "environment reflection",
      "simplex wind field",
      "analytic edge coverage",
      "aerial haze",
    ],
    source: "src/shaders/windwall.wgsl",
    accent: "#d98a4e",
    controls: [
      ctl("wind", "Wind", 0, 2, 0.01, 1),
      ctl("fins", "Fins", 28, 80, 1, 44),
      ctl("glow", "Glow", 0, 2, 0.01, 1),
    ],
  },
  {
    id: "misted",
    touch: "drag",
    // Heavy per pixel on a retina screen; capped so laptop GPUs stay calm.
    maxDpr: 1.25,
    name: "Misted",
    published: "2026-11-05",
    category: "Window",
    tagline: "A fogged window on a wet shopping street at dusk. Wipe it to see out.",
    summary:
      "Breath on cold glass, with a rainy shopping street behind it. Wipe the window to see out.",
    techniques: [
      "render to texture",
      "separable blur",
      "feedback mask",
      "capsule brush stroke",
      "refracting droplets",
      "analytic drip paths",
    ],
    source: "src/effects/misted",
    accent: "#ffb36b",
    controls: [
      ctl("brush", "Brush", 0.5, 2, 0.01, 1),
      ctl("refog", "Refog", 0.2, 3, 0.01, 1),
      ctl("drips", "Drips", 0, 2.5, 0.01, 1),
    ],
    create: (setup) => createMisted(setup, { street: mistedStreet, blur: mistedBlur, step: mistedStep, present: mistedPresent }),
  },
  {
    id: "raking",
    touch: "drag",
    // Heavy per pixel on a retina screen; capped so laptop GPUs stay calm.
    maxDpr: 1.5,
    name: "Raking Light",
    published: "2026-11-06",
    category: "Garden",
    tagline: "A dry garden in the last of the sun, and a rake for you to draw with.",
    summary:
      "Pale gravel raked round mossy boulders in low sun. Press and pull to rake your own lines, and the old pattern slowly comes back.",
    techniques: [
      "persistent height field",
      "ray marching",
      "soft shadows",
      "Voronoi pebbles",
      "signed distance leaves",
      "raking light",
    ],
    source: "src/effects/raking",
    accent: "#cfc6b4",
    controls: [
      ctl("rake", "Rake", 0.6, 1.8, 0.01, 1),
      ctl("depth", "Depth", 0.3, 2, 0.01, 1),
      ctl("drift", "Drift", 0, 3, 0.01, 1),
    ],
    create: (setup) => createRaking(setup, { bed: rakingBed, garden: rakingGarden }),
  },
  {
    id: "ferro",
    // Heavy per pixel on a retina screen; capped so laptop GPUs stay calm.
    maxDpr: 1.25,
    name: "Ferro",
    published: "2026-11-07",
    category: "Magnetism",
    tagline: "Black ferrofluid on yellow lacquer, bristling into spikes over the magnet in your hand.",
    summary:
      "A pool of black ferrofluid on yellow lacquer. Your pointer is the magnet beneath it, and the spikes follow it.",
    techniques: [
      "height-field ray marching",
      "bisection refinement",
      "hexagonal lattice",
      "smooth union",
      "damped spring",
      "Fresnel reflection",
      "tone-weighted supersampling",
    ],
    source: "src/effects/ferro",
    accent: "#e9c21c",
    controls: [
      ctl("field", "Field", 0.3, 1.8, 0.01, 1),
      ctl("spikes", "Spikes", 0.6, 1.6, 0.01, 1),
      ctl("pull", "Pull", 0.4, 2.5, 0.01, 1),
    ],
    create: (setup) => createFerro(setup, ferroWgsl),
  },
  {
    id: "chladni",
    name: "Chladni",
    published: "2026-11-08",
    category: "Sound",
    tagline: "Sand on a singing steel plate, gathering into the figure of whichever note you play.",
    summary:
      "Sand gathers where a singing steel plate stays still. Move to tune the plate, press to knock on it.",
    techniques: [
      "Chladni plate modes",
      "finite-volume advection",
      "upwind scheme",
      "nonlinear diffusion",
      "ping-pong simulation",
      "hashed grain rendering",
      "temper colours",
      "ballistic grains",
    ],
    source: "src/effects/chladni",
    accent: "#2f7de0",
    controls: [
      ctl("bow", "Bow", 0.4, 1.6, 0.01, 1),
      ctl("sand", "Sand", 0.5, 2, 0.01, 1),
      ctl("tempo", "Tempo", 0.4, 2.5, 0.01, 1),
    ],
    create: (setup) => createChladni(setup, { step: chladniStep, present: chladniPresent }),
  },
  {
    id: "thermo",
    touch: "drag",
    name: "Thermochrome",
    published: "2026-11-09",
    category: "Heat",
    tagline: "A black liquid crystal film that blooms through the spectrum wherever it is touched.",
    summary:
      "A black foil that runs through the spectrum wherever it is warm. Trail a finger over it, or press to leave a whole hand cooling.",
    techniques: [
      "ping-pong simulation",
      "heat diffusion",
      "signed distance fields",
      "thermochromic palette",
      "contact pressure map",
      "faceted foil normals",
    ],
    source: "src/effects/thermo",
    accent: "#3fc6b4",
    controls: [
      ctl("warmth", "Warmth", 0.4, 2, 0.01, 1),
      ctl("cool", "Cooling", 0.3, 3, 0.01, 1),
    ],
    create: (setup) => createThermo(setup, { step: thermoStep, present: thermoPresent }),
  },
  {
    id: "harmonograph",
    name: "Harmonograph",
    published: "2026-11-10",
    category: "Drawing",
    tagline: "Two pendulums draw in wet gold on green card, and a sweep of your hand flings the pen wide.",
    summary:
      "Two pendulums draw a figure in gold ink on green card. Sweep your hand to push them and the drawing keeps the gesture.",
    techniques: [
      "harmonograph",
      "decaying Lissajous curves",
      "persistent ink buffer",
      "bounding-box culling",
      "segment distance fields",
      "height-map relief",
      "impulse on an oscillator",
    ],
    source: "src/effects/harmonograph",
    accent: "#d9a441",
    controls: [
      ctl("speed", "Speed", 0.4, 2.5, 0.01, 1),
      ctl("weight", "Weight", 0.5, 2.5, 0.01, 1),
      ctl("damping", "Damping", 0.5, 2.5, 0.01, 1),
    ],
    create: (setup) => createHarmonograph(setup, { draw: harmonographDraw, present: harmonographPresent }),
  },
  {
    id: "moire",
    name: "Moiré",
    published: "2026-11-11",
    category: "Optics",
    tagline: "Two tinted discs of fine rings on a light table, and broad fringes that nobody drew.",
    summary:
      "Two discs of fine rings over a light table. Slide the top one, and the smallest move sends broad fringes sweeping.",
    techniques: [
      "moiré interference",
      "box-filtered square wave",
      "analytic antialiasing",
      "multiplicative compositing",
      "edge-lit acrylic",
      "damped spring",
    ],
    source: "src/effects/moire",
    accent: "#2438c8",
    controls: [
      ctl("pitch", "Pitch", 0.6, 1.6, 0.01, 1),
      ctl("scale", "Scale", 0.97, 1.08, 0.001, 1.02),
    ],
    create: (setup) => createMoire(setup, moireWgsl),
  },
  {
    id: "lido",
    touch: "drag",
    name: "Lido",
    published: "2026-11-12",
    category: "Caustics",
    tagline: "A pool in full sun: a rubber ring adrift, light on the tiles, your fingertip in the water.",
    summary:
      "A pool at noon with a striped ring adrift. Trail your pointer to send a wake across it, press to splash.",
    techniques: [
      "wave equation",
      "gathered caustics",
      "refraction",
      "Beer-Lambert absorption",
      "signed distance torus",
      "procedural mosaic",
    ],
    source: "src/effects/lido",
    accent: "#2fb8cf",
    controls: [
      ctl("sun", "Sun", 0.3, 1.8, 0.01, 1),
      ctl("depth", "Depth", 0.5, 1.8, 0.01, 1),
      ctl("wake", "Wake", 0.3, 2.5, 0.01, 1),
    ],
    create: (setup) => createLido(setup, { sim: lidoSim, surface: lidoSurface, light: lidoLight, present: lidoPresent }),
  },
  {
    id: "survey",
    touch: "drag",
    name: "Survey",
    published: "2026-11-13",
    category: "Cartography",
    tagline: "A coast drawn live as a survey map, and a hand that raises islands out of the sea.",
    summary:
      "A coast drawn live as a topographic map. Sweep over the sea and an island rises, then slowly wears away.",
    techniques: [
      "contour lines",
      "derivative antialiasing",
      "hypsometric tinting",
      "hill shading",
      "ping-pong simulation",
      "cubic B-spline filtering",
    ],
    source: "src/effects/survey",
    accent: "#8c5a2e",
    controls: [
      ctl("detail", "Detail", 0.6, 1.8, 0.01, 1),
      ctl("lift", "Lift", 0.3, 2.5, 0.01, 1),
      ctl("wear", "Wear", 0.2, 4, 0.01, 1),
    ],
    create: (setup) => createSurvey(setup, { sculpt: surveySculpt, present: surveyPresent }),
  },
  {
    id: "vigil",
    name: "Vigil",
    published: "2026-11-14",
    category: "Fire",
    tagline: "A stand of votive candles in a dark chapel, and your hand is the draught.",
    summary:
      "Votive candles burn in a dark chapel. Sweep past and the flames gutter and go out, hold still by a cold one to light it again.",
    techniques: [
      "per-candle springs",
      "layered glass shading",
      "procedural flame",
      "subsurface glow",
      "planar reflection",
      "depth-of-field by tier",
      "filmic tonemapping",
    ],
    source: "src/effects/vigil",
    accent: "#e2442a",
    controls: [
      ctl("breath", "Breath", 0.3, 2.5, 0.01, 1),
      ctl("warmth", "Warmth", 0, 1, 0.01, 0.5),
    ],
    create: (setup) => createVigil(setup, vigilWgsl),
  },
  {
    id: "meadow",
    name: "Meadow",
    published: "2026-11-15",
    category: "Botanical",
    tagline: "A field of tall grass at golden hour that you can run your hand through.",
    summary:
      "Tall grass and poppies with the sun going down behind them. Move through it and the blades part around your hand.",
    techniques: [
      "procedural grass",
      "damped springs",
      "ping-pong simulation",
      "backlighting",
      "aerial perspective",
      "spatial hashing",
    ],
    source: "src/effects/meadow",
    accent: "#e0a24a",
    controls: [
      ctl("wind", "Wind", 0, 2.5, 0.01, 1),
      ctl("glow", "Glow", 0.3, 1.8, 0.01, 1),
      ctl("brush", "Brush", 0.3, 2.5, 0.01, 1),
    ],
    create: (setup) => createMeadow(setup, { spring: meadowSpring, present: meadowPresent }),
  },
  {
    id: "noctiluca",
    name: "Noctiluca",
    published: "2026-11-16",
    category: "Bioluminescence",
    tagline: "A beach at night where the breaking surf glows blue, and so does your touch.",
    summary:
      "A dark beach where plankton flash blue in the breaking surf. Move over the water to leave a trail of sparks.",
    techniques: [
      "ground-plane projection",
      "semi-Lagrangian advection",
      "ping-pong simulation",
      "analytic swash",
      "threshold sparkle",
      "shared WGSL module",
    ],
    source: "src/effects/noctiluca",
    maxDpr: 1.25,
    accent: "#3ad4ff",
    controls: [
      ctl("surf", "Surf", 0, 2, 0.01, 1),
      ctl("glow", "Glow", 0.3, 2, 0.01, 1),
      ctl("linger", "Linger", 0.4, 3, 0.01, 1),
    ],
    create: (setup) => createNoctiluca(setup, { sim: noctilucaSim, crests: noctilucaCrests, present: noctilucaPresent }),
  },
  {
    id: "kintsugi",
    name: "Kintsugi",
    published: "2026-11-17",
    category: "Ceramics",
    tagline: "A broken sea-green bowl you mend with liquid gold.",
    summary:
      "A broken bowl, mended with gold. Touch near a crack and gold runs out along it, press to flood every break.",
    techniques: [
      "sphere tracing",
      "Voronoi edge distance",
      "domain warping",
      "cellular flow along a mask",
      "analytic self-occlusion",
      "soft shadows",
      "Fresnel reflection",
    ],
    source: "src/effects/kintsugi",
    accent: "#1f8f8a",
    controls: [
      ctl("reach", "Reach", 0.4, 2, 0.01, 1),
      ctl("pour", "Pour", 0.5, 2, 0.01, 1),
      ctl("shine", "Shine", 0.3, 2, 0.01, 1),
    ],
    create: (setup) => createKintsugi(setup, { flow: kintsugiFlow, present: kintsugiPresent }),
  },
  {
    id: "calibre",
    touch: "drag",
    // Many layered shapes per pixel; capped so laptop GPUs stay calm.
    maxDpr: 1.25,
    name: "Calibre",
    published: "2026-11-19",
    category: "Horology",
    tagline: "A mechanical watch from behind, ticking in its gold case, with a small lamp in your hand.",
    summary:
      "A mechanical watch seen from behind. Move the lamp to light up its finishes, drag to wind it.",
    techniques: [
      "signed distance fields",
      "anisotropic highlights",
      "angular folding for teeth",
      "per-layer shadows",
      "rotational motion blur",
    ],
    source: "src/effects/calibre",
    accent: "#c9a45c",
    controls: [
      ctl("lamp", "Lamp", 0.3, 2, 0.01, 1),
      ctl("rate", "Rate", 0.5, 2, 0.01, 1),
    ],
    create: (setup) => createCalibre(setup, calibreWgsl),
  },
  {
    id: "enso",
    touch: "drag",
    name: "Ensō",
    published: "2026-11-20",
    category: "Calligraphy",
    tagline: "A loaded brush, a sheet of washi, and one circle of ink.",
    summary:
      "A brush full of ink over a sheet of washi. Press and drag to paint: slow is wide and wet, fast splits into dry streaks.",
    techniques: [
      "ping-pong simulation",
      "anisotropic diffusion",
      "clumped bristle noise",
      "edge darkening",
      "raking light",
    ],
    source: "src/effects/enso",
    accent: "#c7402a",
    controls: [
      ctl("ink", "Ink", 0.5, 1.6, 0.01, 1),
      ctl("brush", "Brush", 0.5, 2, 0.01, 1),
    ],
    create: (setup) => createEnso(setup, { ink: ensoInk, present: ensoPresent }),
  },
  {
    id: "lanterns",
    // Many lanterns tested per pixel, twice over the lake; capped so laptop GPUs stay calm.
    maxDpr: 1.25,
    name: "Lantern Night",
    published: "2026-11-21",
    category: "Festival",
    tagline: "Paper lanterns rising from a mountain lake in the last light, and your hand is the warm air.",
    summary:
      "Paper lanterns climb from a mountain lake. Your pointer is the warm air that carries them, press to let one go.",
    techniques: [
      "uniform arrays",
      "distance fields",
      "distance-lit translucency",
      "hashed particle layers",
      "planar reflection",
    ],
    source: "src/effects/lanterns",
    accent: "#ff9a3c",
    controls: [
      ctl("glow", "Glow", 0.4, 2, 0.01, 1),
      ctl("count", "Lanterns", 0.3, 2, 0.01, 1),
    ],
    create: (setup) => createLanterns(setup, lanternsWgsl),
  },
  {
    id: "ebru",
    touch: "drag",
    name: "Ebru",
    published: "2026-11-22",
    category: "Marbling",
    tagline: "Drop paint on water, pull a stylus through it, and watch it marble.",
    summary:
      "Paint floating on water, marbled the Turkish way. Press to drop paint, drag to pull a stylus through it.",
    techniques: [
      "inverse mapping",
      "analytic Jacobians",
      "exact antialiasing",
      "baking",
      "redraw on change",
    ],
    source: "src/effects/ebru",
    accent: "#d89a36",
    controls: [
      ctl("drop", "Drop size", 0.5, 1.8, 0.01, 1),
      ctl("stylus", "Stylus", 0.5, 2, 0.01, 1),
    ],
    create: (setup) => createEbru(setup, { marble: ebruMarble, present: ebruPresent }),
  },
  {
    id: "focus",
    // Many lights tested per pixel; capped so laptop GPUs stay calm.
    maxDpr: 1.25,
    name: "Rack Focus",
    published: "2026-11-23",
    category: "Photography",
    tagline: "A city avenue after rain, seen through a fast lens that focuses where you point.",
    summary:
      "A wet city avenue through a fast lens that keeps one distance sharp. Point at anything to pull focus there.",
    techniques: [
      "circle of confusion",
      "gathered bokeh",
      "DDA over building fronts",
      "mirrored tracing for wet asphalt",
      "critically damped focus",
    ],
    source: "src/effects/focus",
    accent: "#ffb15c",
    controls: [
      ctl("aperture", "Aperture", 0.3, 1.6, 0.01, 1),
      ctl("exposure", "Exposure", 0.4, 2, 0.01, 1),
    ],
    create: (setup) => createFocus(setup, { still: focusStill, lens: focusLens, glow: focusGlow }),
  },
  {
    id: "koi",
    name: "Koi",
    published: "2026-11-24",
    category: "Pond",
    tagline: "A garden pond seen from above, and the koi come to your hand.",
    summary:
      "Koi glide over the stones of a sunlit pond. Hold still and they come to look, move fast and they scatter, press to feed them.",
    techniques: [
      "three.js",
      "steering behaviours",
      "bodies bent along a spine",
      "wave equation ripples",
      "caustics from a refracted sheet of light",
      "refraction",
    ],
    source: "src/effects/koi",
    accent: "#e8552a",
    controls: [
      ctl("light", "Sunlight", 0.3, 1.6, 0.01, 1),
      ctl("ripples", "Ripples", 0.3, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./koi/scene").then((m) => m.default), threeBlit, [0.05, 0.12, 0.1]),
  },
  {
    id: "vinyl",
    touch: "drag",
    sound: true,
    // Every part of the deck is shaded per pixel; capped so laptop GPUs stay calm.
    maxDpr: 1.25,
    name: "Side A",
    published: "2026-11-25",
    category: "Hi-fi",
    tagline: "A record turning under a still lamp; lean in and the light swings across the grooves.",
    summary:
      "A record turns under a warm lamp. Move to swing the light, press the record to hold or scratch it. The keys and pitch fader work too.",
    techniques: [
      "anisotropic reflection",
      "diffraction grating colour",
      "signed distance parts",
      "projected soft shadows",
      "procedural wood grain",
      "environment reflections",
    ],
    source: "src/effects/vinyl",
    accent: "#c8442a",
    controls: [
      ctl("volume", "Volume", 0, 1, 0.01, 0.6),
      ctl("lamp", "Lamp", 0.4, 1.8, 0.01, 1),
    ],
    create: (setup) => createVinyl(setup, { deck: vinylDeck }),
  },
  {
    id: "snow",
    touch: "drag",
    // Shaded per pixel with a shadow march and the tree's limbs; capped so laptop GPUs stay calm.
    maxDpr: 1.25,
    name: "First Snow",
    published: "2026-11-26",
    category: "Winter",
    tagline: "The first snow of the year on a garden table, and nobody has touched it yet.",
    summary:
      "A garden table under fresh snow at sunrise. Press and drag to write in it, and the falling snow slowly fills it back in.",
    techniques: [
      "height field ray march",
      "ping-pong simulation",
      "diffused ridges",
      "subsurface tint",
      "crystal glints",
    ],
    source: "src/effects/snow",
    accent: "#6f8fc8",
    controls: [
      ctl("tip", "Finger", 0.6, 1.8, 0.01, 1),
      ctl("sun", "Sun", 0, 1, 0.01, 0.3),
      ctl("snowfall", "Snowfall", 0, 1, 0.01, 1),
    ],
    create: (setup) => createSnow(setup, { snow: snowSnow, shade: snowShade, scene: snowScene }),
  },
  {
    id: "cradle",
    touch: "drag",
    sound: true,
    // Ray traced with up to five mirror bounces and two rays a pixel; capped so laptop GPUs stay calm.
    maxDpr: 1.25,
    name: "Cradle",
    published: "2026-11-27",
    category: "Desk",
    tagline: "Five steel balls on a sunlit desk; take hold of one, or three, and let go.",
    summary:
      "Five steel balls that mirror the room and each other. Pull one back, or three, and let go.",
    techniques: [
      "analytic ray tracing",
      "sequential impulses",
      "recursive mirrors",
      "penumbra from disc overlap",
      "synthesised impact sound",
    ],
    source: "src/effects/cradle",
    accent: "#b8b4ac",
    controls: [
      ctl("volume", "Volume", 0, 1, 0.01, 0.6),
      ctl("air", "Air", 0, 1, 0.01, 0.2),
    ],
    create: (setup) => createCradle(setup, { scene: cradleScene }),
  },
  {
    id: "mobile",
    touch: "drag",
    name: "Mobile",
    published: "2026-11-28",
    category: "Sculpture",
    tagline: "A hanging mobile in a white gallery, turning in the air your hand moves.",
    summary:
      "A hanging mobile turns slowly in a white gallery. Sweep past to push it with air, or drag a plate to turn it.",
    techniques: [
      "analytic soft shadows",
      "rigid body rotation",
      "procedural shapes",
      "analytic antialiasing",
      "spotlights",
    ],
    source: "src/effects/mobile",
    accent: "#c63a22",
    controls: [
      ctl("air", "Air", 0, 1, 0.01, 0.5),
      ctl("light", "Light", 0.5, 1.5, 0.01, 1),
    ],
    create: (setup) => createMobile(setup, { scene: mobileScene }),
  },
  {
    id: "lancet",
    name: "Lancet",
    published: "2026-11-29",
    category: "Stained glass",
    tagline: "Three stained glass windows in a stone chapel, and your hand moves the sun behind them.",
    summary:
      "The sun throws three stained glass windows across a marble floor. Move the sun with your pointer, hold to part the clouds.",
    techniques: [
      "projective light",
      "Voronoi leading",
      "jittered light shafts",
      "moulding normals from distance fields",
      "filtered chequer",
    ],
    source: "src/effects/lancet",
    accent: "#2a3fa8",
    controls: [
      ctl("haze", "Haze", 0, 1.5, 0.01, 0.6),
      ctl("clouds", "Clouds", 0, 1, 0.01, 0.4),
    ],
    create: (setup) => createLancet(setup, { scene: lancetScene, bake: lancetBake, soften: lancetSoften }),
  },
  {
    id: "swell",
    touch: "drag",
    name: "Swell",
    published: "2026-11-30",
    category: "Op art",
    tagline: "Op art printed on stretched rubber, and something round is pushing up from beneath.",
    summary:
      "A black and white chequer on rubber, with round forms pushing up from beneath. Your hand raises one of its own.",
    techniques: [
      "domain warping",
      "superellipse dots",
      "analytic edge filtering",
      "height field lighting",
      "spring physics",
    ],
    source: "src/effects/swell",
    accent: "#1a7fd1",
    controls: [
      ctl("rows", "Rows", 14, 40, 1, 24),
      ctl("colour", "Colour", 0, 1, 0.01, 1),
    ],
    create: (setup) => createSwell(setup, { scene: swellScene }),
  },
  {
    id: "penrose",
    touch: "drag",
    name: "Quasicrystal",
    published: "2026-12-01",
    category: "Tiling",
    tagline: "A Penrose tiling that never repeats, whose tiles churn under your hand and turn over in waves when you press.",
    summary:
      "A tiling that never repeats. Tiles churn under your hand, and a press sends a ring of flips across the floor.",
    techniques: [
      "de Bruijn pentagrid",
      "aperiodic tiling",
      "phason flips",
      "phason fields",
      "analytic antialiasing",
    ],
    source: "src/effects/penrose",
    accent: "#e0912f",
    controls: [
      ctl("scale", "Scale", 6, 14, 0.1, 9),
      ctl("colour", "Colour", 0, 1, 0.01, 1),
      ctl("reach", "Reach", 0.3, 2, 0.01, 1),
    ],
    create: (setup) => createPenrose(setup, { scene: penroseScene }),
  },
  {
    id: "isobar",
    touch: "drag",
    name: "Isobar",
    published: "2026-12-02",
    category: "Weather",
    tagline: "The weather from orbit, with the forecaster's chart drawn over it, and your hand is the next storm.",
    summary:
      "The weather from orbit, with the chart drawn over it. Your hand is a storm: hold to wind it up until an eye opens.",
    techniques: [
      "sphere tracing in closed form",
      "domain twist",
      "flow map advection",
      "analytic contours",
      "atmospheric limb",
    ],
    source: "src/effects/isobar",
    accent: "#2f7fd6",
    controls: [
      ctl("storm", "Storm", 0.3, 2, 0.01, 1),
      ctl("density", "Density", 0.4, 1.8, 0.01, 1),
      ctl("chart", "Chart", 0, 1, 0.01, 1),
    ],
    create: (setup) => createIsobar(setup, { ground: isobarGround, clouds: isobarClouds, scene: isobarScene }),
  },
  {
    id: "glyph",
    touch: "drag",
    name: "Glyph Tide",
    published: "2026-12-03",
    category: "Typography",
    tagline: "A flip dot board that spells out a sentence wherever a wave passes, and then takes it back.",
    summary:
      "A flip dot board that spells out words wherever a wave passes. Move to turn the discs, press to send a wave.",
    techniques: [
      "ping-pong state",
      "ray and disc intersection",
      "ordered dither halftone",
      "bitmap type",
      "local shadow test",
    ],
    source: "src/effects/glyph",
    accent: "#ff6133",
    controls: [
      ctl("rows", "Rows", 7, 20, 1, 12),
      ctl("colour", "Colour", 0, 1, 0.01, 1),
    ],
    create: (setup) => createGlyph(setup, { board: glyphBoard, scene: glyphScene }),
  },
  {
    id: "papercut",
    touch: "drag",
    name: "Papercut",
    published: "2026-12-04",
    category: "Paper",
    tagline: "A deep landscape of stacked paper, and a hill rises under your hand.",
    summary:
      "Ten sheets of coloured card cut into a slowly shifting landscape. Move to look between the layers, press to push up a hill.",
    techniques: [
      "level set layering",
      "parallax by slope",
      "height-scaled shadows",
      "raking light",
      "domain-warped noise",
    ],
    source: "src/effects/papercut",
    accent: "#e58a63",
    controls: [
      ctl("depth", "Depth", 0, 3, 0.01, 1),
      ctl("colour", "Colour", 0, 1, 0.01, 1),
    ],
    create: (setup) => createPapercut(setup, { scene: papercutScene }),
  },
  {
    id: "rondo",
    touch: "drag",
    sound: true,
    name: "Rondo",
    published: "2026-12-05",
    category: "Music",
    tagline: "A round instrument with 128 glowing pads. Press a few, and it plays what you wrote.",
    summary:
      "A round instrument that plays every lit pad it reaches. Tap or drag across the pads to write the tune.",
    techniques: [
      "polar layout",
      "anisotropic highlights",
      "subsurface glow",
      "light spill",
      "Web Audio synthesis",
    ],
    source: "src/effects/rondo",
    accent: "#9b6bff",
    controls: [
      ctl("tempo", "Tempo", 60, 140, 1, 92),
      ctl("volume", "Volume", 0, 1, 0.01, 0.6),
    ],
    create: (setup) => createRondo(setup, { scene: rondoScene }),
  },
  {
    id: "perihelion",
    touch: "drag",
    name: "Perihelion",
    published: "2026-12-06",
    category: "Gravity",
    tagline: "Throw a comet past the sun: pull back, aim along the dotted path, let go.",
    summary:
      "Comets fall round a sun and its planets. Press, pull back like a slingshot and let go to throw one.",
    techniques: [
      "inverse-square gravity",
      "Verlet substeps",
      "long exposure accumulation",
      "baked nebula",
      "predicted trajectories",
    ],
    source: "src/effects/perihelion",
    accent: "#5ac8ff",
    controls: [
      ctl("gravity", "Gravity", 0.5, 2, 0.01, 1),
      ctl("exposure", "Exposure", 0.4, 2.5, 0.01, 1),
    ],
    create: (setup) => createPerihelion(setup, { draw: perihelionDraw, sky: perihelionSky, present: perihelionPresent }),
  },
  {
    id: "vanish",
    touch: "drag",
    name: "Vanishing Point",
    published: "2026-12-07",
    category: "Flight",
    tagline: "Doorway after doorway of sunlit colour over still water. Hold to go faster.",
    summary:
      "Painted doorways lead on over still water, one after another. Hold to fly faster, move to steer.",
    techniques: [
      "layered plane walk",
      "polygon distance fields",
      "planar reflection",
      "sun through portals",
      "spring camera",
    ],
    source: "src/effects/vanish",
    accent: "#ff9a5a",
    controls: [
      ctl("cruise", "Cruise", 0.4, 2, 0.01, 1),
      ctl("glow", "Glow", 0, 2, 0.01, 1),
    ],
    create: (setup) => createVanish(setup, { scene: vanishScene }),
  },
  {
    id: "lathe",
    touch: "drag",
    name: "Lathe",
    published: "2026-12-08",
    category: "Turning",
    tagline: "Hot glass on a lathe. Draw beside it, and it takes the shape you draw.",
    summary:
      "A glass vase turning on a lathe. Press and drag down its side, and your line becomes its shape.",
    techniques: [
      "surface of revolution",
      "ray marched crossings",
      "fresnel and tint",
      "black body glow",
      "spring profile",
    ],
    source: "src/effects/lathe",
    accent: "#ff7aa8",
    controls: [
      ctl("spin", "Spin", 0, 3, 0.01, 1),
      ctl("glow", "Glow", 0.3, 2, 0.01, 1),
    ],
    create: (setup) => createLathe(setup, { scene: latheScene }),
  },
  {
    id: "decoupe",
    touch: "drag",
    name: "Découpé",
    published: "2026-12-09",
    category: "Collage",
    tagline: "Painted paper and scissors: pick the shapes up, lay them again, cut another.",
    summary:
      "Leaves, flowers and suns cut from painted paper. Pick up a piece and lay it where you like, tap an empty spot to cut a new one.",
    techniques: [
      "signed distance fields",
      "smooth union of limbs",
      "brush relief",
      "uneven contact shadows",
      "spring physics",
    ],
    source: "src/effects/decoupe",
    accent: "#2140a3",
    controls: [
      ctl("shadow", "Shadow", 0, 2, 0.01, 1),
      ctl("grain", "Grain", 0, 2, 0.01, 1),
    ],
    create: (setup) => createDecoupe(setup, { scene: decoupeScene }),
  },
  {
    id: "quarter",
    touch: "drag",
    name: "Quarter Turn",
    published: "2026-12-10",
    category: "Poster",
    tagline: "A floor of inlaid wooden blocks. Tap one and it rises, turns a quarter and drops back in.",
    summary:
      "Maple blocks inlaid with circles, arches and bars. Tap one to turn it a quarter, drag to turn a whole row.",
    techniques: [
      "ray and box intersection",
      "distance field inlays",
      "soft box shadows",
      "procedural wood grain",
      "spring physics",
    ],
    source: "src/effects/quarter",
    accent: "#d8381f",
    controls: [
      ctl("size", "Tile size", 0.7, 1.4, 0.01, 1),
      ctl("grain", "Wood grain", 0, 2, 0.01, 1),
    ],
    create: (setup) => createQuarter(setup, { scene: quarterScene }),
  },
  {
    id: "whirl",
    touch: "drag",
    name: "Whirl",
    published: "2026-12-11",
    category: "Momentum",
    tagline: "A kinetic sculpture of lacquered spheres on a coral studio sweep: flick it to spin, and the faster it turns the wider it flares.",
    summary:
      "Lacquered spheres wind up a mast in a coral studio. Flick to spin it, and the faster it turns the wider it flares.",
    techniques: [
      "analytic ray tracing",
      "soft shadows",
      "ambient occlusion",
      "ray traced reflection",
      "angular momentum",
    ],
    source: "src/effects/whirl",
    accent: "#f0805a",
    controls: [
      ctl("drive", "Drive", 0, 2, 0.01, 1),
      ctl("gloss", "Gloss", 0, 2, 0.01, 1),
    ],
    create: (setup) => createWhirl(setup, { scene: whirlScene }),
  },
  {
    id: "siesta",
    touch: "drag",
    name: "Siesta",
    published: "2026-12-11",
    category: "Daylight",
    tagline: "Afternoon sun through a wooden blind, lying in stripes across an oak desk and the floor: drag to tilt the slats.",
    summary:
      "Afternoon sun through a wooden blind, lying in stripes across a quiet room. Drag up or down to tilt the slats.",
    techniques: ["three.js", "analytic shadows", "volumetric light", "PBR materials", "tone mapping"],
    source: "src/effects/siesta",
    accent: "#c8894a",
    maxDpr: 1.25,
    controls: [
      ctl("hour", "Hour", 0, 1, 0.01, 0.5),
      ctl("haze", "Haze", 0, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./siesta/scene").then((m) => m.default), threeBlit, [0.2, 0.17, 0.13]),
  },
  {
    id: "shoal",
    touch: "drag",
    name: "Shoal",
    published: "2026-12-12",
    category: "Underwater",
    tagline: "A bait ball of fourteen hundred silver sardines milling under a sunlit surface: hold to sprinkle food, sweep through the school to startle it.",
    summary:
      "Fourteen hundred sardines mill in a ball under a sunlit surface. Hold to feed them, sweep through to startle them.",
    techniques: ["three.js", "flocking", "caustics", "volumetric light", "instancing", "tone mapping"],
    source: "src/effects/shoal",
    accent: "#2f8f9a",
    maxDpr: 1.25,
    controls: [
      ctl("shoal", "Shoal", 0.2, 1, 0.01, 1),
      ctl("light", "Light", 0, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./shoal/scene").then((m) => m.default), threeBlit, [0.02, 0.2, 0.25]),
  },
  {
    id: "topple",
    touch: "drag",
    name: "Topple",
    published: "2026-12-13",
    category: "Chain reaction",
    tagline: "Sixteen hundred lacquered dominoes in one spiral: as the chain falls, their painted backs open into a pinwheel across the floor. Tap to knock one, drag to stand them up.",
    summary:
      "Sixteen hundred dominoes stand in one spiral, and their painted backs show as they fall. Tap to knock one over, drag to stand them up.",
    techniques: [
      "three.js",
      "instancing",
      "constraint physics",
      "depth of field",
      "PBR materials",
      "tone mapping",
    ],
    source: "src/effects/topple",
    accent: "#e8742a",
    maxDpr: 1.25,
    controls: [
      ctl("speed", "Speed", 0.4, 2, 0.01, 1),
      ctl("focus", "Focus", 0, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./topple/scene").then((m) => m.default), threeBlit, [0.16, 0.16, 0.17]),
  },
  {
    id: "hanami",
    touch: "drag",
    name: "Hanami",
    published: "2026-12-14",
    category: "Blossom",
    tagline: "An old cherry tree in full bloom, lit from behind by a low spring sun. Swipe to blow a gust through it and a storm of petals tears loose.",
    summary:
      "An old cherry tree in full bloom, lit from behind. Swipe to blow a gust of petals loose, tap for a puff.",
    techniques: [
      "three.js",
      "procedural tree",
      "instancing",
      "translucency",
      "depth of field",
      "tone mapping",
    ],
    source: "src/effects/hanami",
    accent: "#f2a7bf",
    maxDpr: 1.25,
    controls: [
      ctl("breeze", "Breeze", 0, 2, 0.01, 1),
      ctl("focus", "Focus", 0, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./hanami/scene").then((m) => m.default), threeBlit, [0.75, 0.78, 0.85]),
  },
  {
    id: "globe",
    touch: "drag",
    name: "Snow Globe",
    published: "2026-12-15",
    category: "Winter",
    tagline: "A water-filled snow globe on a desk by a winter window. Press to lift it, shake it, and watch the snow swirl and settle on the village.",
    summary:
      "A snow globe on a desk by a winter window. Press to pick it up, shake it, and the snow settles back on the village.",
    techniques: ["three.js", "transmission", "particles", "shadow map", "depth of field", "tone mapping"],
    source: "src/effects/globe",
    accent: "#9fb7e6",
    maxDpr: 1.25,
    controls: [
      ctl("vigour", "Vigour", 0, 2, 0.01, 1),
      ctl("focus", "Focus", 0, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./globe/scene").then((m) => m.default), threeBlit, [0.04, 0.05, 0.08]),
  },
  {
    id: "kite",
    touch: "drag",
    name: "Sea Breeze",
    published: "2026-12-16",
    category: "Wind",
    tagline: "A stunt kite over a long sunny beach, ribbon tails writing loops in the sky. Take the lines: drag to steer, hold for power.",
    summary:
      "A stunt kite looping over a sunny beach. Press to take the lines: drag left or right to turn, hold for power, tap for a tug.",
    techniques: [
      "three.js",
      "flight model",
      "verlet ribbons",
      "procedural sea",
      "baked clouds",
      "instancing",
      "tone mapping",
    ],
    source: "src/effects/kite",
    accent: "#f2a91d",
    maxDpr: 1.25,
    controls: [
      ctl("wind", "Wind", 0.4, 1.6, 0.01, 1),
    ],
    create: threeEffect(() => import("./kite/scene").then((m) => m.default), threeBlit, [0.55, 0.68, 0.84]),
  },
  {
    id: "balloon",
    touch: "drag",
    name: "Daybreak",
    published: "2026-12-17",
    category: "Flight",
    tagline: "Dawn over a valley of eroded rock, a sky full of hot air balloons. Hold to fire the burner and climb into a different wind.",
    summary:
      "A balloon ride at sunrise, among dozens of others. Hold to fire the burner and climb. Each height has its own wind, so height is how you steer.",
    techniques: [
      "three.js",
      "procedural terrain",
      "height fog",
      "instancing",
      "flight model",
      "tone mapping",
    ],
    source: "src/effects/balloon",
    accent: "#e9a23b",
    maxDpr: 1.25,
    controls: [
      ctl("pace", "Pace", 0.4, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./balloon/scene").then((m) => m.default), threeBlit, [0.8, 0.66, 0.62]),
  },
  {
    id: "marbles",
    touch: "drag",
    sound: true,
    name: "Cat's Eye",
    published: "2026-12-18",
    category: "Play",
    tagline: "A wooden tray of glass marbles in a patch of window sun. Lean it with your hand and they pour, roll and click.",
    summary:
      "Seventy glass marbles in a tray in the window sun. The tray leans toward your hand, and a tap makes them hop.",
    techniques: ["three.js", "transmission", "rigid body", "instancing", "procedural wood", "Web Audio"],
    source: "src/effects/marbles",
    accent: "#e0a24a",
    maxDpr: 1.25,
    controls: [
      ctl("volume", "Volume", 0, 1, 0.01, 0.6),
      ctl("tilt", "Tilt", 0.4, 1.8, 0.01, 1),
    ],
    create: threeEffect(() => import("./marbles/scene").then((m) => m.default), threeBlit, [0.2, 0.13, 0.08]),
  },
  {
    id: "dyehouse",
    touch: "drag",
    name: "Dye House",
    published: "2026-12-19",
    category: "Cloth",
    tagline: "Dip-dyed silks drying in a tall bright hall, glowing where the windows shine through. Take hold of one and pull.",
    summary:
      "Dip-dyed silks hang drying in an old brick hall. Press on a panel to take hold and pull it, let go and it swings back.",
    techniques: ["three.js", "cloth simulation", "Verlet", "translucency", "tinted shadows", "tone mapping"],
    source: "src/effects/dyehouse",
    accent: "#e0306f",
    maxDpr: 1.25,
    controls: [
      ctl("draught", "Draught", 0, 2.5, 0.01, 1),
    ],
    create: threeEffect(() => import("./dyehouse/scene").then((m) => m.default), threeBlit, [0.82, 0.82, 0.83]),
  },
  {
    id: "typewriter",
    touch: "drag",
    sound: true,
    name: "Carriage Return",
    published: "2026-12-20",
    category: "Desk",
    tagline: "A red enamel typewriter on a walnut desk, typing a letter by itself. Press the keys and they strike the page.",
    summary:
      "A red portable typing a short letter by itself. Press its keys to type your own, the space bar for a space and the lever for a new line.",
    techniques: ["three.js", "instancing", "canvas texture", "Web Audio", "shadow maps", "tone mapping"],
    source: "src/effects/typewriter",
    accent: "#d0302a",
    maxDpr: 1.25,
    controls: [
      ctl("volume", "Volume", 0, 1, 0.01, 0.6),
      ctl("pace", "Pace", 0.4, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./typewriter/scene").then((m) => m.default), threeBlit, [0.03, 0.06, 0.04]),
  },
  {
    id: "solstice",
    touch: "drag",
    name: "Solstice",
    published: "2026-12-21",
    category: "Landscape",
    tagline: "A ring of standing stones in the snow on the shortest day. Drag to run the sun until it sets through the stone gate.",
    summary:
      "Standing stones in the snow on the shortest day. Drag sideways to run the sun until it sets through the great stone gate.",
    techniques: [
      "three.js",
      "solar position",
      "shadow maps",
      "procedural sky",
      "procedural geometry",
      "tone mapping",
    ],
    source: "src/effects/solstice",
    accent: "#e9a24a",
    maxDpr: 1.25,
    controls: [
      ctl("pace", "Day speed", 0.2, 3, 0.01, 1),
      ctl("snowfall", "Snowfall", 0, 1, 0.01, 0.35),
    ],
    create: threeEffect(() => import("./solstice/scene").then((m) => m.default), threeBlit, [0.6, 0.62, 0.68]),
  },
  {
    id: "falls",
    touch: "drag",
    name: "Behind the Falls",
    published: "2026-12-22",
    category: "Waterfall",
    tagline: "A cave behind a waterfall. Put your hand in the water and it parts onto a sunlit valley.",
    summary:
      "A mossy cave behind a waterfall, with a valley beyond. Put your hand in the water to part it, press to push it wide open.",
    techniques: [
      "three.js",
      "fluid wake",
      "ray marching",
      "refraction",
      "planar reflection",
      "volumetric light",
    ],
    source: "src/effects/falls",
    accent: "#8fb84a",
    maxDpr: 1.25,
    controls: [
      ctl("flow", "Flow", 0.5, 1.4, 0.01, 1),
      ctl("reach", "Hand size", 0.6, 1.6, 0.01, 1),
    ],
    create: threeEffect(() => import("./falls/scene").then((m) => m.default), threeBlit, [0.05, 0.075, 0.06]),
  },
  {
    id: "honey",
    touch: "drag",
    name: "Slow Pour",
    published: "2026-12-23",
    category: "Breakfast",
    tagline: "Warm waffles, morning sun and a dipper of honey in your hand.",
    summary:
      "Two warm waffles, and you hold the honey. Move to drizzle a thin thread, press to pour.",
    techniques: [
      "three.js",
      "thin film flow",
      "height field ray marching",
      "refraction",
      "absorption",
      "depth of field",
    ],
    source: "src/effects/honey",
    accent: "#e09a2b",
    maxDpr: 1.25,
    controls: [
      ctl("warmth", "Warmth", 0.3, 3, 0.01, 1),
      ctl("pour", "Pour", 0.4, 1.8, 0.01, 1),
    ],
    create: threeEffect(() => import("./honey/scene").then((m) => m.default), threeBlit, [0.3, 0.15, 0.13]),
  },
  {
    id: "musicbox",
    touch: "drag",
    sound: true,
    name: "Silent Night",
    published: "2026-12-24",
    category: "Music box",
    tagline: "A brass music box that plays the carol from its own pins.",
    summary:
      "Every pin on the brass cylinder is a note of Silent Night. Turn the crank, roll the cylinder or strum the steel comb.",
    techniques: [
      "three.js",
      "traced reflections",
      "instancing",
      "bending in the vertex shader",
      "sound synthesis",
      "depth of field",
    ],
    source: "src/effects/musicbox",
    accent: "#d9a441",
    maxDpr: 1.25,
    controls: [
      ctl("volume", "Volume", 0, 1, 0.01, 0.6),
      ctl("pace", "Pace", 0.4, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./musicbox/scene").then((m) => m.default), threeBlit, [0.05, 0.06, 0.14]),
  },
  {
    id: "railway",
    touch: "drag",
    sound: true,
    name: "Branch Line",
    published: "2026-12-25",
    category: "Model railway",
    tagline: "A model railway you can push along by hand.",
    summary:
      "A red steam train in an alpine valley built on a table. Push it along the rails by hand, or tap one of the two lines home to choose its way.",
    techniques: [
      "three.js",
      "procedural terrain",
      "instancing",
      "planar reflection",
      "sound synthesis",
      "depth of field",
    ],
    source: "src/effects/railway",
    accent: "#ff7a5c",
    maxDpr: 1.25,
    controls: [
      ctl("volume", "Volume", 0, 1, 0.01, 0.6),
      ctl("pace", "Pace", 0.4, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./railway/scene").then((m) => m.default), threeBlit, [0.42, 0.55, 0.64]),
  },
  {
    id: "kaleido",
    touch: "drag",
    sound: true,
    name: "Three Mirrors",
    published: "2026-12-26",
    category: "Kaleidoscope",
    tagline: "A handful of cut glass that three mirrors turn into a globe.",
    summary: "A handful of cut glass, made into a globe by three mirrors. Turn it and the pieces fall into a new pattern, or tap to make them jump.",
    techniques: ["three.js", "mirror symmetry", "traced refraction", "instancing", "rigid body simulation", "sound synthesis"],
    source: "src/effects/kaleido",
    accent: "#ffb020",
    maxDpr: 1.25,
    controls: [
      ctl("volume", "Volume", 0, 1, 0.01, 0.6),
      ctl("pace", "Pace", 0, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./kaleido/scene").then((m) => m.default), threeBlit, [0.93, 0.68, 0.2]),
  },
  {
    id: "ice",
    touch: "drag",
    sound: true,
    name: "Singing Ice",
    published: "2026-12-27",
    category: "Frozen lake",
    tagline: "Lake ice so clear that every fracture hangs in it.",
    summary: "A frozen lake as clear as glass, with the low sun behind a ridge of ice. Press to crack it, drag to lead the crack, and listen to it groan.",
    techniques: ["three.js", "solved refraction", "traced ice", "planar reflection", "crack growth", "sound synthesis"],
    source: "src/effects/ice",
    accent: "#35c9d2",
    maxDpr: 1.25,
    controls: [
      ctl("volume", "Volume", 0, 1, 0.01, 0.6),
      ctl("wind", "Wind", 0, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./ice/scene").then((m) => m.default), threeBlit, [0.05, 0.27, 0.36]),
  },
  {
    id: "helium",
    touch: "drag",
    sound: true,
    name: "Helium",
    published: "2026-12-28",
    category: "Foil balloons",
    tagline: "Four gold numerals on ribbons, one of them still waiting for its gas.",
    summary: "Foil balloons in a sunlit room, one still limp on the floor. Hold a numeral to fill it with gas, or pull it about on its ribbon.",
    techniques: ["three.js", "inflated foil simulation", "traced reflections", "sun thrown off foil", "soft body physics", "sound synthesis"],
    source: "src/effects/helium",
    accent: "#e2b04a",
    maxDpr: 1.25,
    controls: [
      ctl("volume", "Volume", 0, 1, 0.01, 0.6),
      ctl("draught", "Draught", 0, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./helium/scene").then((m) => m.default), threeBlit, [0.1, 0.16, 0.12]),
  },
  {
    id: "shepherd",
    touch: "drag",
    name: "Shepherd",
    published: "2026-12-29",
    category: "Planet rings",
    tagline: "A small moon that keeps its own lane clear.",
    summary: "A small moon that keeps a gap open in the rings of a giant planet. Drag it into the ice, and the pieces scatter, tumble and drift away.",
    techniques: ["three.js", "orbital shear simulation", "displaced ring sheet", "ray traced shadows", "cellular ice", "domain warped weather"],
    source: "src/effects/shepherd",
    accent: "#e39a86",
    maxDpr: 1.25,
    controls: [
      ctl("pace", "Pace", 0, 2, 0.01, 1),
      ctl("spray", "Spray", 0, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./shepherd/scene").then((m) => m.default), threeBlit, [0.42, 0.36, 0.34]),
  },
  {
    id: "tilt",
    touch: "drag",
    sound: true,
    name: "Tilt",
    published: "2026-12-30",
    category: "Pinball",
    tagline: "A pinball machine painted in fruit, and it is your ball.",
    summary: "A pinball machine from a sunny milk bar. Press left or right for that flipper, pull to shoot, and shove it, but not too hard.",
    techniques: ["three.js", "steel ball physics", "lamps under lacquer", "planar reflection", "printed artwork in code", "sound synthesis"],
    source: "src/effects/tilt",
    accent: "#ee6f8e",
    maxDpr: 1.25,
    controls: [
      ctl("volume", "Volume", 0, 1, 0.01, 0.6),
      ctl("pace", "Pace", 0.3, 1.3, 0.01, 1),
    ],
    create: threeEffect(() => import("./tilt/scene").then((m) => m.default), threeBlit, [0.86, 0.42, 0.48]),
  },
  {
    id: "salute",
    touch: "drag",
    sound: true,
    name: "Salute",
    published: "2026-12-31",
    category: "Fireworks",
    tagline: "New Year's Eve over a white harbour town, and you hold the rockets.",
    summary: "New Year's Eve over a white harbour town. Tap the sky to send up a rocket, or hold and steer it, and let go to set it off.",
    techniques: ["three.js", "deferred lighting", "light and shadow from every shell", "planar reflection", "procedural town", "analytic particles", "sound synthesis"],
    source: "src/effects/salute",
    accent: "#ff9a5c",
    maxDpr: 1.25,
    controls: [
      ctl("volume", "Volume", 0, 1, 0.01, 0.6),
      ctl("pace", "Pace", 0.3, 1.3, 0.01, 1),
    ],
    create: threeEffect(() => import("./salute/scene").then((m) => m.default), threeBlit, [0.05, 0.10, 0.17]),
  },
  {
    id: "glory",
    touch: "drag",
    name: "Morning Glory",
    published: "2027-01-01",
    category: "Climber",
    tagline: "A climbing plant in a sunlit courtyard, and it grows wherever you draw.",
    summary: "A climbing plant on a sunlit courtyard wall. Draw on the wall and it grows after your finger, then opens into flower.",
    techniques: ["three.js", "procedural growth", "instancing", "light through leaves", "traced sky and bounce light", "shadow mapping"],
    source: "src/effects/glory",
    accent: "#5b7cff",
    maxDpr: 1.25,
    controls: [
      ctl("vigour", "Vigour", 0, 3, 0.01, 1),
    ],
    create: threeEffect(() => import("./glory/scene").then((m) => m.default), threeBlit, [0.56, 0.30, 0.18]),
  },
  {
    id: "cloudburst",
    touch: "drag",
    name: "Cloudburst",
    published: "2027-01-02",
    category: "City rain",
    tagline: "A busy square from above, and umbrellas burst open wherever you bring the rain.",
    summary: "A busy square seen from above. You bring the rain: umbrellas open wherever your shower goes, and it pours when you press.",
    techniques: ["three.js", "crowd simulation", "instancing", "procedural walking", "planar reflections", "wet stone"],
    source: "src/effects/cloudburst",
    accent: "#e5342b",
    maxDpr: 1.25,
    controls: [
      ctl("bustle", "Bustle", 0.2, 1.6, 0.01, 1),
    ],
    create: threeEffect(() => import("./cloudburst/scene").then((m) => m.default), threeBlit, [0.52, 0.49, 0.45]),
  },
]

export const EFFECTS: readonly HeroEffect[] = ENTRIES.map((e) =>
  "wgsl" in e ? { ...e, create: fullscreen(e.wgsl, e.controls, e.renderScale, e.smooth) } : e
)

export type { HeroEffect } from "./types"
