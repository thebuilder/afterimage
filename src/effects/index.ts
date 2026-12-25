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
import { createKoi } from "./koi/pipeline"
import koiPond from "./koi/pond.wgsl"
import koiWater from "./koi/water.wgsl"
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
      "Every thread is walked along a current that keeps turning, so the whole cloth bends with it. Move to comb the threads your way, press and hold to wind them into a whirlpool.",
    explanation: [
      { title: "Lay", body: "Each thread starts at its own spot and follows the current for its whole length." },
      { title: "Pile", body: "Some threads lie high and some low, and the high ones shade the rest." },
      { title: "Shine", body: "Silk is brightest where it lies square to the light, so the sheen slides as the current turns." },
    ],
    rationale: {
      idea: "A current made visible in embroidery silk: thousands of dyed threads that all lie the way the water runs.",
      firstSeconds: "Rich and slow. Rivers of crimson, saffron, bone and teal curl round each other, and thin lights run down single threads.",
      interaction: "You comb it. A stroke lays the threads the way your hand moved, they stay combed for a moment and then drift back, and a held press winds them round your finger.",
      headline: "The lower left, where the current runs long and even and the dye is darkest.",
      nearest: "Iridescent Silk, the other cloth. That is one folded sheet of satin; this is seven thousand separate threads, and what you see is the current that arranges them.",
      risks: "Pattern from edge to edge can shout. The dye runs in broad rivers rather than confetti, and the pile throws real shade, so the eye finds large shapes first.",
    },
    technical: {
      insight: "No thread is stored. All seven thousand are traced again through the current every frame.",
      pipeline: [
        "compute · midpoint streamlines, 7,000 threads of 48 points through curl noise plus the hand's strokes",
        "pass 1 · instanced ribbon strips shaded as round cord, depth tested, 4x multisampled, height kept in alpha",
        "pass 2 · shadow and closeness from that height, halo, filmic tonemap",
      ],
      techniques: [
        "streamline tracing",
        "curl noise",
        "instanced strips from storage",
        "anisotropic silk highlight",
        "height-buffer shadows",
      ],
      notes:
        "A compute pass walks each thread forward from a fixed starting point, 48 steps through the curl of a slowly changing noise. Curl has no sources or sinks, so the threads fold and turn without piling up. Every step looks half a step ahead first: with plain steps the threads creep outward and every eddy opens into a hole. The last sixteen strokes of the hand are added to the current as directions that fade over a second or two, and a held press adds a whirlpool. The draw reads the points straight out of storage as one strip per thread, bends the normal across the ribbon so it looks round, and lights it with a band that depends on the thread's direction, which is what makes silk look like silk. Height goes into the alpha channel, and the last pass uses it to let high threads shade low ones.",
      source: "src/effects/flux",
    },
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
      "Light cannot travel straight this close to a black hole, so the far side of the disk curves up over the shadow. Lean the view with your pointer, and press to drop a cloud of gas in.",
    explanation: [
      { title: "Bend", body: "Each pixel follows a ray of light as gravity pulls it off course." },
      { title: "Cross the disk", body: "Where a ray meets the disk, it picks up its colour." },
      { title: "Brighten", body: "The side of the disk spinning toward you comes out brighter and bluer." },
    ],
    rationale: {
      idea: "A black hole seen from just above its disk, close enough that gravity bends the far side of the disk up and over the shadow.",
      firstSeconds: "Still and monumental: a black sphere ringed by streaming gas, with the stars of a galaxy smeared into arcs around it.",
      interaction: "The pointer leans the camera, and the bent disk reshapes with it, which is what shows the image is light being pulled off course. A press feeds the hole: a cloud of gas spirals in, shears into an arc and flares at the edge.",
      headline: "The black sky either side of the disk and the lower left, where only faint stars sit.",
      nearest: "Perihelion, the other one ruled by gravity. There it throws comets you launch; here it bends the light you see by.",
      risks: "At 180 steps per pixel it is the heaviest single pass in the archive, so it draws at three quarters of the screen and upscales; the disk is soft enough that nobody sees the difference. The image is familiar from film, so it has to be exact to earn its place.",
    },
    technical: {
      insight: "Every pixel traces its own path around the hole.",
      pipeline: [
        "single pass · 180-step geodesic integration per pixel",
      ],
      techniques: [
        "ray integration",
        "gravitational lensing",
        "relativistic beaming",
        "shearing gas noise",
      ],
      notes:
        "Each pixel launches a photon and steps it through the deflection term −1.5·h²·r̂/r⁵, with the specific angular momentum held constant. That single term is enough to produce the photon ring at 1.5 r_s and to lift the far side of the accretion disk up over the shadow. Hot gas stands a little above and below the sheet, gathered as the ray steps through it. Where a ray crosses the equatorial plane the march interpolates back to the exact crossing point, which keeps the disk edge clean. Gas closer in turns faster, which would wind any pattern up for ever, so two copies run on staggered clocks and each fades before it winds too tight, and any streak finer than a pixel fades to its average, because the lens squeezes the far images into a few pixels. The side turning toward the camera is brighter and bluer. The sky is sampled by the bent direction, so the galaxy behind smears into arcs.",
      source: "src/shaders/blackhole.wgsl",
    },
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
      "Waves cross at different angles and speeds under a sky with the sun almost down. Look around with your pointer, and hold to call up a heavier swell.",
    explanation: [
      { title: "Stack waves", body: "Waves of many sizes, each with its own heading, add up to an uneven sea." },
      { title: "Meet the surface", body: "A few steps close in on the exact point where your view hits the water." },
      { title: "Catch the sky", body: "The angle of each wave decides which piece of the sunset it mirrors." },
    ],
    rationale: {
      idea: "An open sea at the very end of the day, with nothing in frame but water, cloud and a low sun.",
      firstSeconds: "Calm and cinematic: a dark swell rolls toward you under clouds lit from below, and the sun lays a path of broken gold across it.",
      interaction: "The pointer turns your head, so the sun's path swings across the water. Hold and the swell builds under you; let go and the sea lies down again.",
      headline: "The darker water in the lower left, and the quiet sky above the clouds.",
      nearest: "Lowlight Harbor, also a sea at dusk. That one is a small illustrated place in sixteen colours; this is a photographic sea with no subject but the water.",
      risks: "A sea with no subject can feel like stock footage, and too much Chop turns the sun's reflection into static, so waves smaller than a pixel are dropped before they can sparkle.",
    },
    technical: {
      insight: "The shader solves where your view meets the waves.",
      pipeline: [
        "single pass · conservative walk plus slope-aware Newton solve, clouded procedural sky, sun path",
      ],
      techniques: [
        "heightfield ray solve",
        "exponential sine waves",
        "Fresnel sky reflection",
        "light through crests",
      ],
      notes:
        "Travelling sines, each shaped by exp(sin−1) so the crests sharpen and the troughs flatten, and each dragging the domain along its own direction so they never line up into a grid. The slope comes free with the height, because the derivative of that shape is just itself times a cosine. The ray walks down from the highest crest in short safe steps and then closes in with two Newton steps that use the slope; jumping straight to Newton overshoots at low angles and leaves lens-shaped swirls. Far out the sea is a flat plane with the same normals. Waves smaller than a pixel are dropped from the shape and kept as roughness, which spreads the sun's path and leans the far water toward higher sky, so the horizon neither sparkles nor breaks up.",
      source: "src/shaders/ocean.wgsl",
    },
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
      "Two invented chemicals react and spread, and what they leave behind is coral. Move and the flesh draws back from your hand. Press to graze it bare, and watch it grow in again.",
    explanation: [
      { title: "Spread", body: "Two chemicals drift through each other at different speeds." },
      { title: "React", body: "Where they meet, one turns into the other and a ridge rises." },
      { title: "Light it", body: "The amount left is read as height and lit through rippling water." },
    ],
    rationale: {
      idea: "A living brain coral seen from just above, whose maze is really being grown by two chemicals as you watch.",
      firstSeconds: "It closes over the frame in the first second, ridge by ridge, then settles into red and gold folds round a few clear pools, with sun rippling across.",
      interaction: "It behaves like something alive. Flesh flinches from your hand at once, and a press eats the ridges down to the bare floor, which the coral then grows back over from the edges.",
      headline: "The lower left, on the darker, redder lobe of the head.",
      nearest: "Ebru, the other pattern that forms in front of you. There you lay the paint down; here it grows by itself, and all you can do is take away.",
      risks: "Fine detail everywhere fights type, so the ridges are large and the head falls into shade at the edges. The simulation steps are small and cheap; the first second and a half runs more of them.",
    },
    technical: {
      insight: "Nobody drew the maze. It is what two chemicals do when one eats the other.",
      pipeline: [
        "pass 1..12 · Gray-Scott step on a 640-cell rgba16float ping-pong, 40 per frame while it first grows",
        "last pass · cubic height, self-shadow, groove shade, caustics, wet skin",
      ],
      techniques: [
        "reaction-diffusion",
        "ping-pong targets",
        "bicubic height field",
        "short shadow march",
        "procedural caustics",
      ],
      notes:
        "Two chemicals live in the red and green channels of a half-float ping-pong pair. Each step is a nine-point Laplacian plus the Gray-Scott reaction term; a five-point stencil grows along the pixel axes and comes out looking woven. Feed and kill drift over the frame and over time, so grooves run long in one place and break into cups in another and the pattern never quite rests. A few hollows never close and stand open to the sand. The hand is a stroke between two pointer positions that removes the second chemical. The display pass reads the field through a cubic filter, because a linear one shows the grid as facets, rounds it into a ridge profile, lays it over broad lobes, walks eight steps toward the light for shade, and adds light that comes back out of the grooves as green.",
      source: "src/effects/reaction",
    },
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
      "Three inks fall into a tray of lit water and the water does the rest. Drag to push it and leave ink behind your hand, press for more. Vorticity sets how tightly it curls.",
    explanation: [
      { title: "Push", body: "Drops and your hand set the water moving." },
      { title: "Balance", body: "Water cannot be squeezed, so the shader finds the pressure that makes it go round instead." },
      { title: "Carry", body: "The ink rides along, and the light underneath shows how much of it there is." },
    ],
    rationale: {
      idea: "Ink dropped into clear water over a light table, with the real behaviour of water underneath it.",
      firstSeconds: "Bright and quiet: jets of indigo, rose and saffron meet in lit water, fold into one another and break into curls.",
      interaction: "Your hand is in the water. It pushes a current, the current curls into pairs of eddies, and the ink you leave behind shows every one of them long after you stop.",
      headline: "The clear, bright water between the blooms.",
      nearest: "Ebru, the other colour on water. There paint lies on the surface and keeps its edges; here it is in the water, and it folds, thins and mixes.",
      risks: "Three inks can end as mud, so they absorb light like real dyes, the stronger one keeps its colour where two meet, and all of them slowly thin out. Solving the pressure takes sixteen passes, which is why the water runs on a much smaller grid than the ink.",
    },
    technical: {
      insight: "The water and the ink run on different grids: 320 cells for the motion, 1,180 for what you see.",
      pipeline: [
        "pass 1 · advect the water, add curl, drops and the hand",
        "pass 2..18 · divergence, then 16 Jacobi pressure steps",
        "pass 19 · subtract the pressure gradient",
        "pass 20 · carry the ink",
        "last pass · light through the ink",
      ],
      techniques: [
        "semi-Lagrangian advection",
        "pressure projection",
        "vorticity confinement",
        "absorption colour",
        "split grids",
      ],
      notes:
        "A small incompressible fluid solver. Each step looks backwards along the velocity to find what arrives at a cell, which stays stable at any speed, adds a force along the curl gradient to put back the eddies that this smears out, and then removes the part of the motion that would squeeze the water: the divergence is solved for a pressure with sixteen Jacobi steps, starting from last frame's answer, and its gradient is taken away. That projection is what makes a push roll up into a pair of eddies instead of just spreading. Wherever there is ink the water is also stirred by small eddies of its own, which is what breaks a falling plume into curls. The inks are three amounts carried on a finer grid, and colour is the light left after passing through them, so where they overlap they darken the way dyes do.",
      source: "src/effects/ink",
    },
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
      "Every plate is a solid tile of its own, riding in and out over the fire. Move to pry the shell open where you point, and press to send a ring of lifting plates round the ball.",
    explanation: [
      { title: "Cut", body: "A sphere is cut into triangles, and each becomes a block with sides." },
      { title: "Lift", body: "Noise, your hand and each press decide how far every block stands out." },
      { title: "Light", body: "The window side throws real shadows; the gaps are lit from inside." },
    ],
    rationale: {
      idea: "A white ceramic ball made of loose tiles, with something molten inside it.",
      firstSeconds: "Sculptural and calm: a glazed shell turns slowly against grey plaster, breathing in continents, with ember light leaking through the seams.",
      interaction: "You pry it open. Plates facing your hand slide out, twist and show the fire under them, each by its own amount, and a press rolls a wave of them right round the ball.",
      headline: "The bare plaster to the left of the ball, all the way down to the lower left.",
      nearest: "Whirl, the other studio object. Whirl is glossy candy you flick to spin; this is matt ceramic you prise apart.",
      risks: "A ball on a plain ground is a familiar composition, so the material has to hold up close: bevels, cut sides, cast shadows and the heat between plates are all there for that.",
    },
    technical: {
      insight: "Real geometry: every plate is its own prism of seven triangles, moved whole in the vertex stage.",
      pipeline: [
        "pass 1 · the shell from the light's side, into a 1024² distance map",
        "pass 2 · core and shell into an multisampled colour + depth target",
        "pass 3 · the fire alone at a quarter of the size", "pass 4 · plaster wall, cast shadow, spilled light",
      ],
      techniques: [
        "custom geometry",
        "vertex displacement",
        "shadow mapping",
        "screen-space normals",
        "multisampling",
      ],
      notes:
        "An icosahedron is split three times and every triangle becomes a loose prism: a top face and three cut sides that reach down to the core. The vertex stage moves whole prisms, from noise sampled at a rounded position so that neighbours move in continents, from the angle to the pointer, and from the time since the last press. The same function places the plates for the camera and for the light, so the shadow map always matches. The fragment stage takes its normal from how position changes across the pixel quad, which keeps the facets flat, adds a bevel near the edges, and warms the cut sides with depth. A surface has no depth attachment, so all of it is drawn offscreen and set into the plaster scene in a last pass.",
      source: "src/effects/lattice",
    },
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
      "Every bird follows only its neighbours, and the great shape is what that adds up to. Your pointer is a falcon: fly it at the flock and the birds open, bank and close. Press to stoop.",
    explanation: [
      { title: "Look around", body: "Each bird takes in the birds near it: where they are, where they head." },
      { title: "Take fright", body: "A startled bird startles its neighbours, so alarm crosses the flock as a wave." },
      { title: "Bank", body: "Birds that roll show their whole wings, which is the dark band you see." },
    ],
    rationale: {
      idea: "A starling murmuration at dusk over a flooded marsh, with you as the falcon.",
      firstSeconds: "Still water, rose sky, reeds, and a great living cloud of birds pouring itself from one shape into the next.",
      interaction: "It is a hunt. The flock splits round the falcon, a wave of alarm runs away from it through the birds, and they close up again behind you.",
      headline: "The dark bank and still water along the bottom, and the empty sky the flock leaves on the left.",
      nearest: "Shoal, the other crowd. Those are fish in blue water, near enough to count; these are far off against the light, and you see the shape before the birds.",
      risks: "Small dark marks can read as noise, so the birds have wings that beat and the flock has depth. Each simulated bird checks every other, so only 1,200 think and the rest keep them company.",
    },
    technical: {
      insight: "Only 1,200 birds think. Each leads fifteen more that exist only while they are drawn.",
      pipeline: [
        "compute · O(n²) flocking in three dimensions with contagious alarm, ping-pong storage",
        "pass 1 · 19,200 instanced birds of six triangles, multisampled",
        "pass 2 · sky, cloud, woods in mist, falcon, water that mirrors the flock, reeds",
      ],
      techniques: [
        "compute shader",
        "3D flocking",
        "excitable alarm wave",
        "instancing from storage",
        "planar reflection",
      ],
      notes:
        "Reynolds flocking in a compute pass: cohesion toward the local middle, alignment with the local heading, separation up close, plus a slow swirling wind that folds the crowd and a roost that wanders over the marsh. Every bird tests every other, which is the wrong algorithm above a few thousand but beats a spatial hash here. Alarm works like a nerve: a bird fires when a neighbour fired a moment ago, then rests, so a fright travels as a front rather than all at once, and frightened birds roll. The draw stage bends the whole crowd like a sheet in slow wind, gives each simulated bird fifteen companions on slow orbits, builds body and wings from the vertex number alone, beats and folds them, and turns them with the bank angle. The marsh mirrors the same bird buffer, stretched by the ripples.",
      source: "src/effects/boids",
    },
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
      "Droplets rise from a pool of chrome, hang and sink back in, and every one sends a ring across the mirror. Move to draw the metal up under your hand, press to strike the pool.",
    explanation: [
      { title: "Rise", body: "Each droplet pulls a neck out of the pool and lets go." },
      { title: "Find the skin", body: "The view steps forward until it touches the metal." },
      { title: "Reflect", body: "What you see is the studio: softboxes, a sunset wall, the other drops." },
    ],
    rationale: {
      idea: "Droplets of liquid chrome rising out of a mirror-flat pool in a film studio.",
      firstSeconds: "Glossy and slow: heavy drops stretch out of the metal and hang there, carrying a whole lit room on their skin.",
      interaction: "The metal answers like a magnet is under your hand: a peak climbs toward it. A press strikes the pool, and the ring runs through every reflection in it.",
      headline: "The long calm stretch of pool in the lower left.",
      nearest: "Ferro, the other liquid that answers a magnet. Ferro is black and grows spikes; this is bright, round and all reflection.",
      risks: "Metaballs are a familiar demo, so the room has to carry it: the softboxes have ribs, frames and real positions. It draws a little under full size with its edges filtered, which keeps the march affordable.",
    },
    technical: {
      insight: "The metal look comes from what the surface reflects, not from its colour.",
      pipeline: [
        "pass 1 · sphere-traced pool and droplets, one reflected bounce, softboxes placed in the room",
        "pass 2 · edge filter and upscale",
      ],
      techniques: [
        "signed distance fields",
        "smooth minimum",
        "positioned area lights",
        "fresnel",
      ],
      notes:
        "Seven droplets and a rippling pool share one distance field, joined with a polynomial smooth minimum so they neck and part like a liquid. The environment is what makes it read as metal: rectangular softboxes that hang at real heights with ribs and black frames, a warm sunset wall on one side and magenta on the other. Because the boxes have positions rather than just directions, their reflections slide and shrink the way they do on a real car. Rays that skim the pool run out of steps before they reach the far side, so those fall back to the flat mirror.",
      source: "src/shaders/chrome.wgsl",
    },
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
      "Light goes in at the top of each stone, bounces between its facets and comes out split. Move to tip the stones and change their colours, press to shove them outward in a ring.",
    explanation: [
      { title: "Cut", body: "Scattered points divide the table into stones with polished facets, above and below." },
      { title: "Bounce", body: "Six colours are followed through each stone, off as many inside faces as it takes." },
      { title: "Throw", body: "A thin film passes some colours and sends the rest back, onto the table." },
    ],
    rationale: {
      idea: "A handful of cut dichroic glass laid out on a white table in low sun.",
      firstSeconds: "Bright and crisp: clean white, long coloured shadows, and stones full of light, violet in one facet and gold in the next.",
      interaction: "The stones tip toward your hand and shuffle aside, and every facet changes colour with the angle. A press shoves them outward in a ring.",
      headline: "The lower left, where fewer stones lie and the table is nearly bare.",
      nearest: "Lancet, the other coloured glass. Lancet is a dark nave with the sun behind a window; this is loose glass in daylight, close enough to pick up.",
      risks: "A mosaic can read as wallpaper, so the pieces have gaps, thickness and shadows, and thin out where the title sits. The light is followed for five bounces at most, against a dozen planes.",
    },
    technical: {
      insight: "Nothing inside a stone is painted. It is the table and the room, seen round four corners.",
      pipeline: [
        "pass 1 · Voronoi stones as convex solids, six colours traced through up to five bounces, dichroic film, coloured shadows",
        "pass 2 · edge filter",
      ],
      techniques: [
        "Voronoi borders",
        "thin-film dichroism",
        "total internal reflection",
        "spectral refraction",
        "coloured shadows",
      ],
      notes:
        "Each stone is a Voronoi cell, and its edge is the true bisector between two middles, found with a second search round the nearest one; the usual difference of distances gives edges that swell and pinch. That border gives each piece its walls; a bevel above each wall, three facets on top and four below close it into a convex solid. A ray refracts in at the top and is followed from plane to plane, reflecting wherever it meets the inside of a face too flatly to leave, once for each of six colours with its own refractive index. Where it comes out it finds the table or the studio above. Half the stones are clear, the rest carry a film whose colour depends on angle, and the shadow on the table takes the colour the film lets through.",
      source: "src/shaders/prism.wgsl",
    },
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
      "The curtains are marched through the high air as real folds seen from below, and the lake shows them twice. Move to stir them, hold to set off a storm.",
    explanation: [
      { title: "Hang a curtain", body: "Seen from above, an aurora is one long folded line." },
      { title: "Look up through it", body: "Each view ray climbs through the air and gathers the light it passes." },
      { title: "Colour by height", body: "Oxygen green low down, magenta and violet above." },
    ],
    rationale: {
      idea: "Northern lights from the shore of a frozen valley, with the whole sky lying in the lake.",
      firstSeconds: "Still and cold: green curtains with violet tops fold slowly over a snow peak, and the water carries them upside down.",
      interaction: "The sky answers you. Curtains brighten and gather where you point, the snow under them turns green, and a held press works them up into a storm.",
      headline: "The dark water in the lower left.",
      nearest: "Solstice, the other cold landscape. There you move the sun across a day; here it is night, and the light is in the air itself.",
      risks: "Auroras are a common wallpaper, so the curtains have to be true folds with rays in them, not smears, and the storm a brightening, not a wobble. Forty-four layers a pixel is the budget.",
    },
    technical: {
      insight: "The curtains are not painted on the sky. Each pixel looks up through forty-four layers of it.",
      pipeline: [
        "pass 1 · 44-layer march through folded curtains, ray-marched snow range, spruce, lake reflection",
        "pass 2 · edge filter",
      ],
      techniques: [
        "volumetric emission",
        "folded domain",
        "ridged terrain march",
        "ordered jitter",
        "planar reflection",
      ],
      notes:
        "Seen from above an aurora is a few long folded lines with brighter posts along them. The shader keeps that map and, for each pixel, climbs through forty-four layers of high air, gathering the light of whatever curtain the ray is near at that height. That gives perspective for free: overhead you look along the rays and they converge, near the horizon they stand up. Colour follows real emission, oxygen green low down and magenta to violet above. No curtain is ever thinner than one step of the climb, and ordered jitter hides the rest. The mountains are a real height field, ridges that branch and sharpen toward the tops, with snow wherever the rock is not too steep to hold it, lit by a thin moon and the sky. The lake looks up through the same march with its rays bent by small ripples.",
      source: "src/shaders/aurora.wgsl",
    },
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
      "Several dyes are woven into one cloth, and the angle decides which you see. Move to draw the folds after your hand, hold to catch the cloth under your finger and wind the folds round it.",
    explanation: [
      { title: "Fold", body: "Long folds run one way, then gather, split and die out." },
      { title: "Weave", body: "The threads carry several dyes, and the slope of the cloth picks between them." },
      { title: "Shine", body: "Light off parallel threads makes a band across each fold, not a spot." },
    ],
    rationale: {
      idea: "A sheet of shot silk lying in long folds, the kind that changes colour as it turns.",
      firstSeconds: "Soft and expensive: deep folds slide past with a bright band down each one, peacock blue going to violet, magenta and red where the cloth turns.",
      interaction: "You handle it. The folds lean after your hand, and holding catches the sheet and winds every fold that runs past round your finger, until you let go.",
      headline: "The lower left, where the folds are broad and the shine is held back.",
      nearest: "Dye House, the other silk. Those are whole panels hanging in a hall; this is the cloth itself, an arm's length away.",
      risks: "Oil-slick colour is a common trend and turns to sludge if every hue shows at once, so the dyes sit on one ramp and only the lean of the cloth moves along it. The weave fades out before it can shimmer.",
    },
    technical: {
      insight: "The colour is not where the cloth is but which way it leans.",
      pipeline: [
        "single pass · folded height field, twill weave, anisotropic satin light, shot-silk dye ramp, fold shadows",
      ],
      techniques: [
        "pleated height field",
        "anisotropic highlight",
        "angle-driven colour",
        "band anti-aliasing",
      ],
      notes:
        "The height is a stack of rounded pleats with sharp valleys, all running one way and led astray by slow bends, so folds gather and split like a sheet pulled from a corner. Light is worked out from the direction of the threads, not only from the surface normal, which stretches the highlight into the band that satin has. The dyes sit on a ramp from peacock blue through violet and magenta to copper, and the lean of the cloth against the threads picks the place on it, with the sheen drawn from a little further along. The weave is laid out in the sheet, so it bunches where the cloth climbs. A few steps toward the light find the shade of the next fold.",
      source: "src/shaders/silk.wgsl",
    },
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
      "Bolts jump from the coil, burn for a beat and strike again somewhere else, and the whole room is lit by them. Reach out and one comes to your hand. Hold to call three.",
    explanation: [
      { title: "Strike", body: "Each bolt picks an end point and finds a crooked way there." },
      { title: "Fork", body: "Side branches leave the channel and die in the air." },
      { title: "Light the room", body: "Brick, copper and the wet floor are lit by where the bolts are." },
    ],
    rationale: {
      idea: "A Tesla coil firing in an old brick power hall, with a film of water on the floor.",
      firstSeconds: "Tense and dark: a copper coil hums, then a white-blue bolt cracks out and for a moment you see the whole room.",
      interaction: "The bolt comes to you. Your hand is the nearest ground, so the coil strikes it and keeps striking, and the light in the hall swings round as you move. Hold and it roars: the bolt thickens and the whole hall lights up.",
      headline: "The dark brick left of the coil and the floor in front of it.",
      nearest: "Vigil, the other dark room lit by its subject. A candle leans and gutters; this attacks.",
      risks: "Lightning is loud and flashing fights reading, so bolts overlap instead of blinking and the room never goes fully black between them. It draws at 0.85 of the screen with its edges filtered.",
    },
    technical: {
      insight: "The bolts are the only lamps in the room, so every surface tells you where they are.",
      pipeline: [
        "pass 1 · sphere-traced coil, brick hall with arched windows, six forked bolts, traced wet-floor mirror",
        "pass 2 · edge filter and upscale",
      ],
      techniques: [
        "kinked noise paths",
        "sphere tracing",
        "moving light sources",
        "planar reflection",
      ],
      notes:
        "A bolt is a line between two points pushed sideways by noise with straight runs between its corners, because lightning kinks and does not curve. The coil is a small distance field inside a bounding box, so the empty hall costs nothing to march. Each bolt lights the room as three lamps spread along its length, on the brick, on the winding and in the haze. The hall is a box worked out in closed form, bricks, windows and all, which makes it cheap enough to look up again in the corrugated aluminium and in the wet floor, where the coil and the bolts are traced a second time.",
      source: "src/shaders/arcs.wgsl",
    },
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
      "Every tile is two bent tubes, and a coin toss picks how it lies, which decides the whole maze. Move to feed the gas near your hand, and press to send a charge out through the glass.",
    explanation: [
      { title: "Tile", body: "Each square holds two quarter circles, turned one way or the other." },
      { title: "Join", body: "They always meet at the edges, so the tube runs on across the board." },
      { title: "Charge", body: "Pulses travel through the gas and light the steel below." },
    ],
    rationale: {
      idea: "A neon maker's board: a maze of bent glass tube that nobody designed, with current running through it.",
      firstSeconds: "Low and close over blackened steel: tubes glow blue, pink and orange, districts wake and rest, and pulses run off into the dark.",
      interaction: "Your hand is a source. The gas near it burns brighter and the pulses show where the paths lead, and a press sends a ring of charge out through the whole maze.",
      headline: "The lower left, where the board is widest between the nearest tubes.",
      nearest: "Rondo, the other board of lights. There you switch single lamps on and off; here the light has to follow the pipe.",
      risks: "It is a pattern before it is a picture, so it needs the low camera, the real glass and the reflection to feel like a place.",
    },
    technical: {
      insight: "Turn every tile the same way and the maze becomes a grid of circles.",
      pipeline: [
        "pass 1 · marched slab of Truchet tubes, brushed steel floor, light summed along the arcs",
        "pass 2 · edge filter",
      ],
      techniques: [
        "Truchet tiles",
        "arc-length parametrisation",
        "slab-bounded march",
        "planar reflection",
      ],
      notes:
        "Every tile picks one of two arc pairs from a hash. Every arc joins a side edge to a top or bottom one, so if even tiles run from side to top and odd ones from top to side, a pulse always enters the next tile at the beat it left the last, whatever the coins said. The tubes are marched as real round glass, but only inside the thin slab that holds them, so 26 steps are enough. The light on the steel is summed over the nearest eight arcs, each counted for the share of the line it covers, so two arcs that meet add up to one unbroken tube and no tile edge shows.",
      source: "src/shaders/truchet.wgsl",
    },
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
      "A pixel-art harbour: a town climbing its hill, boats at the quay, a lighthouse on its rock, all of it mirrored in the swell. Tap the water to drop a stone, or the sky for a shooting star.",
    explanation: [
      { title: "Build the town", body: "Mountains, clouds, two rows of houses, a church, moored boats and the lighthouse are all drawn from formulas at a coarse pixel grid. Now and then somebody turns a light on." },
      { title: "Mirror it", body: "Below the quay each pixel looks up at its reflection, nudged sideways row by row by the swell and by any ripple that passes." },
      { title: "Snap to sixteen colours", body: "A checkerboard dither picks between the two nearest colours, so gradients become pixel art." },
    ],
    rationale: {
      idea: "A pixel-art harbour town at dusk, where a lighthouse sweeps the evening and the sea mirrors every pixel of it.",
      firstSeconds: "Still and nostalgic: lit windows under a big moon, boats nodding at the quay, long clouds with the last light on their bellies and two beams turning on their own.",
      interaction: "The water answers where you touch it: rings run out under the pointer, a tap drops a stone and breaks the reflections up, and a tap on the sky sends a shooting star from that spot.",
      headline: "The dark open water in the lower left, below the lighthouse, where only short dashes of swell move.",
      nearest: "Deep Water, also a dusk sea. That one is a photoreal ocean; this is a small illustrated place with people in it, drawn in sixteen colours.",
      risks: "Pixel art can read as a retro gimmick, so the scene has real light: roofs, ridges and the tower all turn a lit side to the moon. Too fine a Resolution loses the chunky charm. It is one cheap pass, so speed is not the worry.",
    },
    technical: {
      insight: "Swapping a palette by slot number recolours the whole scene the way old consoles did, without redrawing anything.",
      pipeline: [
        "single pass · procedural town, mountains and sky at art-pixel resolution, mirrored water, ripple rings, Bayer dither, indexed palette",
      ],
      techniques: [
        "pixel quantisation",
        "Bayer ordered dither",
        "indexed palette swap",
        "procedural architecture",
        "planar reflection",
        "gully-lit ridgelines",
      ],
      notes:
        "Every fragment is snapped to its art-pixel cell first, so the whole scene evaluates once per cell and edges stay hard at any screen size. Houses are cells along the quay: a hash decides each one's width, height, gable or eaves, chimney and which windows are lit, and a slow clock re-rolls one now and then. Mountain flanks compare the ridge height on either side of a point, further apart the deeper it lies, which reads as gullies and gives each spur a side for the moon. The water evaluates the scene a second time at the mirrored point, with a per-row offset, squashed ripple rings and short dashes of swell. Colour is computed loosely, then a 4x4 Bayer threshold is added and the result matched to the nearest of sixteen Dusk slots; the output is that slot's colour in whichever palette is selected, so Frost and Ember are pure lookups.",
      source: "src/shaders/harbor.wgsl",
    },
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
      "A fluorescent risograph poster of a sunset over water, every tone made of dots. Move the loupe to read them up close while the three plates slide out of register, and press to knock the drums apart.",
    explanation: [
      { title: "Separate", body: "The picture is drawn as three tones, one for each ink, the way a printer splits artwork into plates." },
      { title: "Screen", body: "Each tone becomes a field of dots on its own tilted grid, bigger where the ink is darker." },
      { title: "Press", body: "The inks are laid over warm paper one at a time and multiply where they overlap, slightly out of line with each other." },
    ],
    rationale: {
      idea: "A risograph poster of a sunset, printed in three fluorescent inks that slip out of register under your hand.",
      firstSeconds: "Warm and tactile: a light paper ground and bright dots, the opposite of the dark glowing heroes around it, with hills across the water, a boat with a tanned sail and ripples moving on the sea.",
      interaction: "The plates part as the pointer moves, showing how the colours are built, and a loupe magnifies the dots so the print becomes the picture. A press jolts the drums and they shudder back into place.",
      headline: "The bare paper in the sky and margins. Dark type reads on it like ink on a real poster.",
      nearest: "Lowlight Harbor, which also imitates an old medium and also sets a sun over water. That one is a dark screen in sixteen colours; this is ink on paper, and the only light-ground effect so far.",
      risks: "The loupe could feel like a demo trick, and a large Register makes it look broken rather than printed. Dense dots can shimmer when scaled down on a phone.",
    },
    technical: {
      insight: "Real misregistration is the whole plate moving, so each ink samples both the artwork and its dot grid through the same offset.",
      pipeline: [
        "single pass · procedural art separated into three tones, three rotated cosine halftone screens, subtractive overprint, a turned ring and glass over the magnified print",
      ],
      techniques: [
        "AM halftone screening",
        "cosine spot function",
        "subtractive ink mixing",
        "plate misregistration",
        "magnifier remap",
      ],
      notes:
        "Each plate uses a cosine spot function, 0.5 + 0.25(cos 2πx + cos 2πy), thresholded against the tone. It gives round dots in the highlights, a checkerboard at 50% and round holes near solid, and because it is continuous across cells there are no seams even though the tone is read per pixel. The screens sit at 75°, 15° and 45°, so overlapping inks form rosettes instead of a beat pattern. Coverage is anti-aliased with fwidth of the spot value, roughened with high-frequency noise gated by tone so blank paper stays clean, and modulated by low-frequency starvation and fine grain. Inks are transmittances multiplied over the paper in press order. The loupe remaps the print coordinate toward the pointer before anything is sampled, so it magnifies dots, grain and misregistration together.",
      source: "src/shaders/overprint.wgsl",
    },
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
      "An antique bust turning in a dark room, drawn only in letters: heavy capitals where the light lands, thin ones where it falls away. Move the pointer to carry the lamp, press to reset the type.",
    explanation: [
      { title: "Light the form", body: "The screen is divided into letter-sized cells, and each one works out how much light lands on the marble behind it." },
      { title: "Choose a letter", body: "Fourteen letters are lined up by how much ink they use, from a full stop to an @, and each cell takes the one that matches its brightness. Edges get a stroke that follows the outline." },
      { title: "Cast the shadow", body: "Cells that miss the sculpture look at the wall instead, where the lamp leaves a pool of dots and the head blocks out its shadow." },
      { title: "Reset the type", body: "A press sends a ring out through the page, and every letter it crosses is picked again before it settles." },
    ],
    rationale: {
      idea: "A classical head typeset entirely in letters, lit by a lamp you hold, so the light itself is written.",
      firstSeconds: "A marble face looks slowly aside in a dark room, and only then do you see that the brow, the lips and the locks of hair are all made of type.",
      interaction: "The pointer is the lamp. Moving it rewrites the whole face, hollows the eyes, swings the typed shadow across the wall. A press sends a ripple of scrambled letters out from your hand.",
      headline: "The dark left half and lower left, where the wall stays unlit until the lamp is carried there. On a phone the bust rises and leaves the lower third empty.",
      nearest: "Glyph Tide, the other picture made of characters. There the type is the surface and moves like water; here every letter is chosen for its ink to describe light on a solid form.",
      risks: "ASCII art can read as a terminal novelty, so the type is soft inked letterforms in warm and cold light, not green phosphor, and the subject is a face, which the eye reads from very little. Too much churn would read as noise, so cells only change near the edge of a brightness step.",
    },
    technical: {
      insight: "Letters make a usable grey scale once they are sorted by how much ink they lay down, and a face survives that scale better than any other subject.",
      pipeline: [
        "single pass · per-cell sphere trace of a modelled head, warm key from a moving lamp, cold rim from behind, ambient occlusion and soft shadows, glyph lookup from a packed 5x7 font",
      ],
      techniques: [
        "ASCII shading",
        "coverage-sorted glyph ramp",
        "bit-packed bitmap font",
        "sphere tracing",
        "soft shadows",
        "bounding-sphere culling",
      ],
      notes:
        "Every fragment snaps to the centre of its letter cell before anything is computed, so all pixels in a cell agree on one ray, one brightness and one letter. The head is a signed distance field mirrored left to right: skull, jaw, brow, lids, a straight nose, lips, ears, and a cap of locks bound by a band, on a neck that turns it against the shoulders. Rays march only between the entry and exit of a bounding sphere. A warm lamp carries the form, a cold light from behind draws the far cheek, and hollows see less of the room. The lit value picks one of fourteen glyphs sorted by pixel count on a ramp of even steps, with a per-cell offset that re-rolls now and then. Where the normal turns edge-on the cell takes a stroke from the angle of the outline instead. The font is 5x7 bits packed into two u32s per glyph and read bilinearly, then thresholded, which rounds the pixel letters into soft inked forms.",
      source: "src/shaders/letterlight.wgsl",
    },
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
      "Look up the side of a building clad in polished flaps. Lying flat they mirror the last of the sunset; lifted by the wind, or by your hand, they turn to the blue and show the lamps burning behind them.",
    explanation: [
      { title: "Hang the flaps", body: "Each flap is a real plate on a hinge along its top edge. The look through a pixel is followed past the few flaps it can meet, nearest first." },
      { title: "Let the wind in", body: "Gusts come down the street with a sharp leading edge and a slow fall behind it, torn into streaks, and every flap flutters a little out of step with its neighbours." },
      { title: "Mirror the evening", body: "The metal has almost no colour of its own. It shows the sky, the roofs across the street and the wet road, so a flap's angle decides whether it burns orange or goes deep blue." },
    ],
    rationale: {
      idea: "A mirrored facade at dusk whose thousands of hinged plates hold the sunset between them, and lose it wherever the wind lifts them.",
      firstSeconds: "Scale and light at once: a wall running away down the street with a whole sunset broken into tiles across it, and gusts travelling through as bands of blue and lamplight.",
      interaction: "Your hand is wind. The flaps under it lift, turn from sunset to night blue and let warm light out from behind; move and the gust drags after you, press and a ring of opening flaps runs off along the wall.",
      headline: "The lower left, far down the street, where the flaps are small, dark and hazy.",
      nearest: "Truchet, the other field of small repeated parts that answers in waves. Truchet is a flat diagram of light; here the parts are metal plates in perspective that show only what they reflect.",
      risks: "Thousands of small mirrors could shimmer, so each has a soft pressed belly, the city they reflect is drawn large and soft, and haze takes the far end. It is one pass that walks nine cells at most.",
    },
    technical: {
      insight: "A wall of mirrors shows the wind as light: tilt a flap by a few degrees and it stops looking at the horizon and starts looking at the sky.",
      pipeline: [
        "single pass · perspective ray to the wall, a short walk through the cells a flap could reach, ray and plate hits composited front to back, reflection of a procedural dusk street, lamps in the gaps",
      ],
      techniques: [
        "cell traversal",
        "ray and plate intersection",
        "environment reflection",
        "simplex wind field",
        "analytic edge coverage",
        "aerial haze",
      ],
      notes:
        "The wall is the plane z = 0 with one flap to a cell, and the camera looks along it from the street. A ray enters the slab a flap could swing through, then steps from cell to cell the way a voxel traversal does. In each it intersects the plate at that flap's current angle and adds what it finds under what is already there, weighted by how much of the pixel the plate covers, so edges stay smooth without extra samples. From outside, the plate is polished metal with a pressed belly, a small random lean and faint brushing; its normal reflects the view into a function that draws the sky from ember to blue, two rows of roofs and a wet road. From below it is satin, lit by the tube behind it. The swing is a function of the cell alone: torn gusts with a sharp front, flutter, a Gaussian lift under the hand that trails its motion, and a ring from the last press.",
      source: "src/shaders/windwall.wgsl",
    },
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
      "Breath on cold glass, and behind it a rainy street in the blue hour. Wipe the window and the lamps, shops and umbrellas come clear; every drop on the glass holds the street upside down.",
    explanation: [
      { title: "Build the street", body: "Shops with lit windows, awnings, street lamps, cars and people under umbrellas are drawn small, with their long reflections in the wet road, since they are only ever seen out of focus." },
      { title: "Remember the glass", body: "A texture records how clear each part of the window is. The finger clears a stroke and pushes water to its edges, and every frame the fog creeps back, faster in some patches than others." },
      { title: "Fog it", body: "The street is blurred along each axis at a fraction of its size. Fogged glass shows that glow, whitened by the breath; wiped glass shows the street itself, just out of focus." },
      { title: "Hang the drops", body: "Each drop is a lens. It looks up the street through itself, upside down and small, and the heavy ones let go and run, each leaving a clear trail." },
    ],
    rationale: {
      idea: "A fogged window on a rainy street at dusk that you wipe clear with your hand, and that slowly mists over again.",
      firstSeconds: "Blue evening and amber shop light, soft through misted glass; then an unseen finger draws a heart in the breath and the street shows through the line.",
      interaction: "A fingertip wipes a line, a press wipes with the side of the hand. Water gathers under the stroke and runs, your mark stays, and over a few seconds the glass forgets you.",
      headline: "The fog itself. Untouched glass is a soft, low-contrast surface, and the lower left sits on the dark pavement.",
      nearest: "Rack Focus, the other view of a city at night through a lens. There you pull focus along an avenue; here the glass between you and the street is the subject, a wet surface that remembers where you touched it.",
      risks: "Bokeh alone looks like a stock photo, so there is a real street behind the glass with depth, traffic and people going home. Blurring it at full size would be slow, so it is drawn and blurred small. Wiping could get old, so drops keep running and the finger draws something new when you leave it.",
    },
    technical: {
      insight: "A drop on a window is only a second lookup into a picture of the street, turned upside down, so one small render can stand behind the glass, inside the fog and in every drop on it.",
      pipeline: [
        "fragment · the street, 720 px on its long edge: shops, lamps, traffic, umbrellas and wet reflections",
        "fragment × 2 · separable blur at 150 px for the glow behind the fog",
        "fragment · window state, up to 1100 px, rgba16float ping-pong: clear and water, finger stroke with a pushed-up edge, patchy refog, running drops",
        "fragment · fog, wiped glass, water ridges and three sizes of refracting drops",
      ],
      techniques: [
        "render to texture",
        "separable blur",
        "feedback mask",
        "capsule brush stroke",
        "refracting droplets",
        "analytic drip paths",
      ],
      notes:
        "The street is a perspective box: two walls of shopfronts, awnings and upper windows, a road that gives them back drawn out by its own grain, lamps, a signal, cars and silhouettes under umbrellas. It is drawn once a frame at 720 texels, then blurred along each axis at 150 for the glow that fogged glass keeps. The window's own state is a half-float ping-pong: red is how clear the glass is, green is water. The pointer is stamped as a capsule from the previous position to this one, which keeps fast strokes continuous, and pushes water to its lower side. Drips are analytic: each lane holds one drop whose head hangs, lets go and catches, and both passes evaluate the same path from a shared module, so the head always sits on its trail. In the present pass a drop is a tear-shaped lens with its own normal: it samples the street mirrored through itself, darkens at its far rim and carries a glint. When nobody is there an unseen finger draws a heart, and the next time a smile.",
      source: "src/effects/misted",
    },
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
      "Pale gravel raked into furrows round mossy boulders, a few maple leaves and a low sun that draws every line. Press and pull to rake your own. Leave it alone and the old pattern slowly comes back.",
    explanation: [
      { title: "Keep the gravel", body: "The height of the gravel lives in a texture. It starts as the gardener left it: rings round the stones, straight rows between, moss at the foot of each boulder." },
      { title: "Pull the rake", body: "Your rake has seven teeth and trails your hand on a short pole, so it turns the way a real one does. It overwrites what was there, throws up a low bank on each side and leaves the turned gravel a little damp." },
      { title: "Bring the sun down low", body: "Every pixel looks toward the sun across the furrows and past the stones. With the sun this low, ridges a few millimetres high throw shadows you can count." },
    ],
    rationale: {
      idea: "A dry stone garden late in the day that you can rake yourself, in light low enough to show every line.",
      firstSeconds: "Quiet and tactile: chalk-pale gravel in long furrows, split boulders in vivid moss, red leaves, and shade from a tree out of sight sliding over all of it.",
      interaction: "Press and pull and seven teeth plough through the old lines, curving as your hand curves. It is the thing everyone wants to do in such a garden and never may.",
      headline: "The straight rows on the left, an even pale field with no stone in it. On a phone, the rows below the last stone.",
      nearest: "First Snow, which also keeps the marks you press into a surface. There you break fresh snow with a finger; here you replace one careful pattern with another, and the garden puts itself right when you leave.",
      risks: "Even rows can shimmer or read as stripes, so ridges waver, crumble and are built of single pebbles that fade before they are finer than a pixel. The stones are marched only where a ray comes near one.",
    },
    technical: {
      insight: "Raking light is how conservators find hidden texture: a light skimming at a low angle turns heights too small to see into long shadows.",
      pipeline: [
        "cpu · rake head dragged on a short pole behind the pointer, slow low sun, the old pattern healed back after a rest",
        "fragment · gravel height, freshness and moss kept in a ping-pong texture; strokes drawn by their distance to the rake's path",
        "fragment · marched boulders with split faces, lichen and moss; furrow and stone shadows toward the sun; single pebbles; maple leaves",
        "fragment · edge filter",
      ],
      techniques: [
        "persistent height field",
        "ray marching",
        "soft shadows",
        "Voronoi pebbles",
        "signed distance leaves",
        "raking light",
      ],
      notes:
        "The bed is an rgba16float ping-pong texture laid over the visible ground: height, how freshly it was turned, and moss. The first frame fills it from a formula: rings are ridges of the distance to the stones, merged with a smooth minimum so neighbours share them, and straight rows stop just short of the last ring. A stroke is drawn by projecting each texel on the rake's path this frame and turning its sideways offset into teeth, with the head's direction blended from the last frame to this one so curves have no joints. In the picture the gravel is a plane nudged by its height; each pebble is a Voronoi cell with its own tilt, grey and dark gap, faded out by pixel footprint. Furrows shade each other in nine short steps, boulders in up to twenty-six. The boulders are ellipsoids cut by seven smooth planes each and roughened by value noise, with a ball round every one so a ray far from it takes one long step.",
      source: "src/effects/raking",
    },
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
      "A mirror-black pool on a sheet of yellow lacquer with a magnet beneath it. Where the field is strong the surface breaks into a crown of spikes, and the crown follows your hand.",
    explanation: [
      { title: "Pour the pool", body: "The fluid is a soft blob with a heavy, rounded lip, joined by a tapering arm to wherever the magnet is, so it reaches toward it." },
      { title: "Switch on the field", body: "Spikes stand on a hexagonal lattice. Each one only grows where the magnet's field at its foot passes a threshold, which is how real ferrofluid decides between smooth and spiked, and it leans out along the field." },
      { title: "Light it like a product", body: "The camera looks down through a long lens. The fluid is almost black, so all you see is the studio in it: tall light strips, a softbox overhead and the yellow of the table coming back up from below." },
    ],
    rationale: {
      idea: "A pool of black ferrofluid on yellow lacquer that bristles into a crown of spikes wherever you hold the magnet.",
      firstSeconds: "A hard, saturated yellow with one mirror-black pool on it, its crown of needles slowly wandering as an unseen magnet circles underneath.",
      interaction: "The pointer is the magnet. Spikes rise only where you hold it, and a quick move pulls the crown away so the pool stretches out after it, smooth and spikeless, until it catches up.",
      headline: "The bare yellow lacquer on the left. The pool lives right of centre and never leaves the table.",
      nearest: "Liquid Chrome, the other glossy liquid. Chrome is molten forms merging under hard light; this is a single pool that answers a field, with a structure, the spike lattice, that only appears under force.",
      risks: "Marching a height field could be slow, so only pixels whose ray can meet the pool march at all. Mirror-bright needles alias badly, so those pixels take two looks and average them the way the eye would. A black blob could be dull, so the ground is the loudest colour in the set.",
    },
    technical: {
      insight: "Ferrofluid only grows spikes above a critical field strength, so a soft threshold on the field at each spike's foot is enough to make them appear and vanish convincingly.",
      pipeline: [
        "cpu · magnet follows the pointer or an idle loop; pool centre chases it on a damped spring",
        "fragment · tilted long-lens camera, 96-step height-field march with bisection, smooth-union pool and arm, hexagonal spike lattice gated and leaned by the field, two tone-averaged samples on the fluid only, an edge filter, studio reflection with Fresnel, clear-coated lacquer with the pool's shade and mirror image",
      ],
      techniques: [
        "height-field ray marching",
        "bisection refinement",
        "hexagonal lattice",
        "smooth union",
        "damped spring",
        "Fresnel reflection",
        "tone-weighted supersampling",
      ],
      notes:
        "The pool is a signed distance: a wobbling disc at the spring-driven pool centre, smoothly unioned with a tapered capsule out to the magnet, so a fast move stretches it into an arm. Height is a rounded lip at the edge plus a low dome, a heap under the magnet and the spikes: a concave cone on every cell of a hexagonal lattice, scaled by a smoothstep of the field at the cell's foot and sheared outward along the field. The camera is orthographic and tilted, so each pixel's ray is a straight line from the top of the scene to the floor; it steps down that line and bisects the crossing. Pixels that can meet the fluid take two jittered rays, each compressed by its own brightness before averaging, so one hot glint cannot win a pixel and the needle tips stay clean. Where the surface turns quickly the reflection is blurred by how far the normals spread. The lacquer carries a tight contact shade, a wide warm one, and a dark mirror image of the pool under its clear coat. On narrow screens the camera pulls back so the pool still fits.",
      source: "src/effects/ferro",
    },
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
      "White sand on a plate of heat-blued steel, gathering along the lines that stay still. Move across the screen to tune the plate, or knock on it and watch the sand leap and settle again.",
    explanation: [
      { title: "Find the still lines", body: "Each note sets the plate ringing in a standing wave. Most of the plate moves up and down, but along certain lines it never moves at all." },
      { title: "Shake the sand", body: "Grains on a moving patch are tossed into the air and land a little further downhill of the motion, so over a few seconds they all end up on the still lines." },
      { title: "Tune between notes", body: "Only a true resonance makes the plate ring. Halfway between two notes it barely moves, so the old figure holds until the next note pulls the sand apart." },
      { title: "Blue the steel", body: "Heated steel turns straw, bronze, purple and then blue. The polish mirrors a softbox, and since the plate really bends, the reflection ripples in the same figure as the sand." },
    ],
    rationale: {
      idea: "A plate of blued steel ringing on one brass screw, with white sand running off the moving parts and gathering on the still lines into the note's Chladni figure.",
      firstSeconds: "Peacock steel floating over an apricot studio sweep. The sand starts evenly dusted, and within two seconds it visibly crawls into a crisp, symmetric figure.",
      interaction: "Moving across the screen tunes the plate, so you play an instrument by sight: between resonances the sand only shivers, and landing on one makes it race into a new figure. A press knocks on the steel, and a ring of sand jumps away from your finger.",
      headline: "The bare paper sweep on the left. The plate floats right of centre.",
      nearest: "Membrane, the other pattern that grows. Membrane is chemistry spreading on its own; here every grain is pushed by a physical standing wave, the figure is exact and symmetric, and it changes the moment you change the note.",
      risks: "A crossfade between pictures would read as fake, so the sand is a real simulation that never loses a grain. A flat plate seen from above looks like a diagram, so it is a slab in a lit room with heaps that throw shade. Half floats leak sand on deep piles, so the state is full precision.",
    },
    technical: {
      insight: "Sand on a vibrating plate drifts down the gradient of the squared amplitude, so moving density along that gradient, conservatively, draws an exact Chladni figure without tracking a single particle.",
      pipeline: [
        "cpu · note follows the pointer across the screen, or walks the resonances on its own; resonance strength falls off between whole notes; a press becomes a knock on the plate",
        "fragment × 4 · finite-volume sand step on a 512² grid: upwind drift toward the nodal lines, scattering that grows with the plate's motion, and an outward push behind a knock, ping-ponged in r32float",
        "fragment · perspective plate with temper colours and a softbox in its polish, bent by the standing wave; three layers of hashed grains, heaps with relief and cast shade, grains in flight, brass screw, soft shadow on the paper",
      ],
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
      notes:
        "A free square plate clamped at its centre rings in modes cos(nπx)cos(mπy) ± cos(mπx)cos(nπy); the plate walks a list of ten of them, and resonance strength falls smoothly to nothing halfway between two. The sand is a density on a 512 by 512 grid. Each step moves it across every cell face with an upwind flux driven by minus the gradient of the squared amplitude, and adds scattering whose strength grows with the local motion plus a little that grows with pile depth, so heaps slump along their line. Because every face's flow leaves one cell and enters its neighbour, no sand is ever lost; the grid is r32float, since half floats round away the trickle arriving at a deep pile. In the present pass every pixel's ray meets the plate's level directly, with the slab's rolled edge found by sliding its outline down along the ray. The slope of the standing wave tilts the normal, slowed to a visible breath as if under a strobe. Sand is three layers of round grains on tilted grids, closing up into heaps whose height comes from the density and which step toward the window to find their own shade. Loose grains over moving patches fly short arcs, each launched as hard as the plate moves under it.",
      source: "src/effects/chladni",
    },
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
      "A crumpled sheet of black thermochromic foil that runs through rust, gold, green, blue and violet wherever it is warmed. Trail a finger, or press to leave a whole hand cooling on it.",
    explanation: [
      { title: "Remember the heat", body: "The sheet keeps a temperature for every patch. A touch adds heat, it spreads a little sideways through the film, and it slowly bleeds away into the room." },
      { title: "Press a hand", body: "A palm is not evenly warm and does not touch evenly. The pads of the fingers and the mound of the thumb press hard, the creases and the hollow of the palm hardly at all, and the film climbs toward skin temperature and stops." },
      { title: "Read it as colour", body: "Liquid crystal reflects a different colour at each temperature: black when cool, then rust through to violet, and round again where it is hottest, so a fresh print carries fine nested bands of colour." },
    ],
    rationale: {
      idea: "A black thermochromic film that holds the heat of a touch as colour, blooming through the spectrum where it is warmed and fading back to black as it cools.",
      firstSeconds: "Crushed black foil full of broken window light, then an unseen palm presses flat and lifts, leaving a handprint in vivid nested bands, creases and all, that slowly cools from violet to rust and is gone.",
      interaction: "The pointer is a warm fingertip, and how long you linger is the colour. Press and a whole hand goes down where you are. Every mark cools back through the spectrum, so you are drawing with time.",
      headline: "The black film on the left. The unseen hand only presses right of centre, and everything it leaves fades to black, so the left stays clear.",
      nearest: "Misted, the other surface that remembers your touch. Misted wipes fog away to reveal a street behind; here nothing is revealed, the touch itself becomes the image, and its colour tells how warm and how recent it was.",
      risks: "A plain heat map would read as a thermal camera, so the film is an object: a crumpled metal foil whose every facet mirrors the room, with the colour lying in it. A cartoon hand would cheapen it, so the print has real proportions, pads, joints and palm lines, and blurs as the heat spreads.",
    },
    technical: {
      insight: "Letting the film climb toward a skin temperature, instead of adding heat, means a press can be as long as you like: the print saturates at the colours of a hand and never burns out.",
      pipeline: [
        "cpu · pointer strokes joined only within one gesture; an unseen hand presses a palm on a timer while nobody touches, and a press lays one under the pointer",
        "fragment · heat step on a capped grid: diffusion, exponential cooling, segment-shaped fingertip deposit, palm print with pads, joints and palm lines",
        "fragment · crumpled foil from three sizes of Voronoi facet, each mirroring two windows and a lamp, stained by a thirteen-stop liquid crystal palette",
      ],
      techniques: [
        "ping-pong simulation",
        "heat diffusion",
        "signed distance fields",
        "thermochromic palette",
        "contact pressure map",
        "faceted foil normals",
      ],
      notes:
        "Heat lives in an rgba16float ping-pong buffer capped at 900 pixels on its long edge. Each frame it is mixed toward its neighbours, multiplied down by an exponential cooling term, and nudged to exactly zero. A fingertip deposits heat along the segment from the last pointer position, divided by the segment's length so slow strokes run hot, with a small floor so a swipe still shows. A palm is a distance field: three pads, four fingers that fan out of its knuckle arc, and a thumb leaving low on its side. A second function says how firmly the skin lies at each point, with the pads bulging and the joints, the heart and head lines and the hollow of the palm lifted clear; heat climbs toward skin temperature times that pressure. The present pass runs heat through thirteen stops and round the spectrum a second time at the top. The foil is crushed: Voronoi cells at three sizes each tip a slightly dished plane their own way, so every facet finds a different piece of the room, and the creases between them glint.",
      source: "src/effects/thermo",
    },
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
      "A brass drawing machine swings its pen over deep green card, laying a fine figure in raised gold ink. Move the pointer to push the pendulums, and the figure keeps your gesture as it winds back in.",
    explanation: [
      { title: "Swing the pendulums", body: "Each axis is driven by two pendulums at nearly the same rate. Their sum beats slowly, and x against y in a simple ratio, such as two to three, sets the figure." },
      { title: "Let it die away", body: "Every swing loses a little energy each cycle, so the loops shrink toward the middle, and the table turns slowly beneath the pen so they never retrace." },
      { title: "Give it a push", body: "Moving the pointer adds to the pendulums' velocity in the direction you move. The pen stays where it is but sets off on a wider, new path, and the damping winds it back in." },
      { title: "Lay the gold", body: "Each frame only the pixels near the pen's path are touched. The sheet remembers how thick the ink lies and how wet it still is, so lines stand up from the card, cross over each other and catch the window." },
    ],
    rationale: {
      idea: "A brass drawing machine that traces a fine, ever-tightening figure in gold ink on green card, and that you can push.",
      firstSeconds: "Two brass arms are already swinging, and big confident loops of wet gold race across deep green card; within seconds dozens of fine lines have built up into a woven figure.",
      interaction: "The pointer pushes the pendulums the way a hand would: sweep across the sheet and the pen is flung wide in that direction at once, then winds back into the figure. The sheet keeps every push, so each drawing is a record of how you handled the machine.",
      headline: "The bare green card on the left. The figure is drawn right of centre and never leaves its circle.",
      nearest: "Ink, the other effect where ink lands on paper. Ink is a fluid that blooms and drifts; here a single precise line is laid by machinery, nothing moves once drawn, and the picture is made of time.",
      risks: "A shader redrawing the whole curve every frame would be slow, so the sheet keeps the ink and only the pixels near this frame's stretch of path do any work. Thin lines on a flat ground read as a chart, so the ink has thickness and shine and the card has fibres, a plate mark and raking light.",
    },
    technical: {
      insight: "Keeping the drawing in a texture and inking only the stretch of path the pen covered this frame makes an endlessly growing figure cost almost nothing, however many loops it holds.",
      pipeline: [
        "cpu · each pendulum's amplitude and phase carried frame by frame; pointer movement added to their velocity as a push; sheet timing and the box the pen swept this frame",
        "fragment · ink pass on a screen-sized half-float sheet: pixels outside the swept box copy through; the rest measure distance to flat-ended segments of the path and add thickness and wetness",
        "fragment · cotton card with fibres and a plate mark, gold relief lit from the ink's height, wet shine behind the pen, brass arms and boss with their shadows",
      ],
      techniques: [
        "harmonograph",
        "decaying Lissajous curves",
        "persistent ink buffer",
        "bounding-box culling",
        "segment distance fields",
        "height-map relief",
        "impulse on an oscillator",
      ],
      notes:
        "Each axis is the sum of two damped sines at nearly equal frequency, so the axis beats slowly, and the axes run in a simple ratio that changes from sheet to sheet; the whole is rotated by a slowly turning table. Each pendulum's amplitude and phase are carried on the CPU. Pointer movement, turned into the table's frame, is added to the pendulums' velocity: position and new velocity give a new amplitude and phase, capped so the pen stays on the card, and the pen swings off on the new path without a jump. The ink lives in an rgba16float ping-pong buffer at screen resolution: red is how thick it lies, green how wet it is. Each frame the CPU evaluates the pen along the frame's stretch of pendulum time and passes the bounding box; pixels outside it copy their ink and return. The present pass takes the slope of that thickness as a normal, so every line is a small ridge of gold flake that mirrors a window and a lamp, brighter while it is wet. When the swing has died away the pen lifts, the sheet clears, and a new one begins with the next ratio.",
      source: "src/effects/harmonograph",
    },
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
      "Two acrylic discs, cobalt and vermilion, each printed with fine rings and pinned over a light table. The top one slides with your hand, and the smallest move sends broad fringes sweeping.",
    explanation: [
      { title: "Print the rings", body: "Each disc is a set of concentric rings, drawn from the distance to its centre. The lines are box-filtered over each pixel, so they stay crisp up close and fade to an even tone where they get finer than a pixel." },
      { title: "Stack the discs", body: "Light from the table passes through one ink and then the other, so the two multiply. Where rings fall between each other the light is blocked; where they line up it gets through. That slow alternation is the moiré." },
      { title: "Slide the top one", body: "The pointer moves the top disc a small fraction of its own travel, on a stiff spring. A shift of one ring width moves every fringe by a whole fringe." },
      { title: "Press it", body: "A press bends the top disc under your finger. The rings bulge, a target of fringes opens round the dent, and it springs back when you let go." },
    ],
    rationale: {
      idea: "Two transparent discs of fine rings where the picture you see is the interference between them and not on either disc.",
      firstSeconds: "Crisp, coloured and precise: cobalt and vermilion acrylic glowing on a light table, with broad dark fringes already turning slowly through both.",
      interaction: "The pointer slides the top disc, and moiré magnifies the motion, so a hand moving a few centimetres reshapes the whole figure. A press dents the acrylic, and a target of new fringes springs open under the finger.",
      headline: "The empty light table on the left. The discs are pinned right of centre.",
      nearest: "Overprint, the other effect about inks layered on a light ground. Overprint is a printed picture with misregistered colours; here nothing is drawn at all, and the only picture is what two simple patterns make between them.",
      risks: "Fine rings alias into false moiré of the screen's own, so every line is box-filtered over its pixel footprint. Two flat discs could look like a diagram, so they are objects: tinted acrylic with glowing cut edges, a degree scale, brass pins and shadows of their own rings on the table.",
    },
    technical: {
      insight: "Moiré is a magnifier for motion: shifting one pattern by a single line width moves every fringe by a whole fringe, so a tiny input reads as a big, smooth change.",
      pipeline: [
        "cpu · disc layout from aspect; top disc follows the pointer at a fraction of its travel on a stiff, slightly underdamped spring, or a slow loop when idle; a springy dent under a press",
        "fragment · light table with the shadows of both ring sets, two box-filtered ring discs multiplied through tinted acrylic, glowing cut edges, graduated margin, brass pins, window sheen",
      ],
      techniques: [
        "moiré interference",
        "box-filtered square wave",
        "analytic antialiasing",
        "multiplicative compositing",
        "edge-lit acrylic",
        "damped spring",
      ],
      notes:
        "Each disc's rings are a square wave in the distance to its centre divided by the pitch. Instead of thresholding, the shader integrates the wave over the pixel's footprint: the difference of the wave's running integral at either side divided by the width. Up close that gives crisp antialiased edges; where rings fall below a pixel it settles to an even tone, so the screen grid never adds its own moiré. The same integral with a wider footprint draws the soft shadows of the rings on the table. Table light is multiplied by the lower ink and acrylic, then by the upper, so overlapping lines go nearly black and fringes appear where the sets fall in and out of step. The rings cover half of every cycle, which is where the fringes are strongest. The dye carries light sideways and lets it out at the cut edges, which glow. A press pushes the upper rings aside round the finger, on a spring that overshoots as it lets go. The top disc is drawn a hair out of scale, which adds circular fringes to the hyperbolic ones the offset makes.",
      source: "src/effects/moire",
    },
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
      "The edge of a lido at noon, a palm's shadow on the stone and a striped ring turning on the water. Trail the pointer to send out a wake that bends the light on the floor and pushes the ring away. Press to splash.",
    explanation: [
      { title: "Ripple the water", body: "A wave equation runs twice a frame on a patch of water. Your fingertip presses it down along its path, the ring shoves it as it drifts, and the pool wall throws the ripples back." },
      { title: "Bend the light", body: "Every patch of the surface turns the sunlight a little to one side. For each spot on the floor, the light from all round that lands there is added up, and the bright threads appear by themselves." },
      { title: "Look through", body: "The view is bent at the surface and followed down to the wall or the floor, so tiles and lane line sway, and water takes the red out of the light the further it travels." },
      { title: "Float the ring", body: "It rides on springs: a passing hand carries it off, a press pushes it under and it bobs up again." },
    ],
    rationale: {
      idea: "The edge of a sunlit lido with a rubber ring adrift, where your fingertip trails through the water and the light on the floor follows.",
      firstSeconds: "Summer at once: warm stone with a palm's shadow on it, water the colour of a postcard, threads of light sliding over the tiles, and a red and white ring turning slowly.",
      interaction: "The pointer is a fingertip in the water. Drag it and a wake opens behind you, the light on the floor gathers and breaks, the lane line sways, the ripples come back off the wall and the ring drifts off on them.",
      headline: "The stone deck on the left, warm and nearly flat, where dark or white type reads cleanly. On a phone the deck runs along the bottom.",
      nearest: "Ocean, the other water. Ocean looks across open sea at the sunset; here you look down through clear water at the light it throws.",
      risks: "Tracing light through water sounds heavy, so it is gathered on a 512 grid over a small neighbourhood only. A pattern of light that repeats gives the trick away, so it comes from the waves themselves and never does.",
    },
    technical: {
      insight: "Caustics need no pattern: move each bit of light by the slope of the water above it, add up where it lands, and the threads on a pool floor draw themselves.",
      pipeline: [
        "cpu · fingertip stroke cast onto the water, idle drops, the ring's drift, spin and bob",
        "fragment × 2 · wave equation on a 512 ping-pong grid, reflected at the wall and swallowed at the open edges",
        "fragment · slopes of the ripples plus eleven wandering wind waves",
        "fragment · light gathered on the floor from 121 neighbouring slopes",
        "fragment · refracted walls and floor in mosaic, absorption, sky and sun on the surface, marched rubber ring, limestone deck under a palm's shadow",
      ],
      techniques: [
        "wave equation",
        "gathered caustics",
        "refraction",
        "Beer-Lambert absorption",
        "signed distance torus",
        "procedural mosaic",
      ],
      notes:
        "The water is a nine metre square of heights in centimetres in an rgba16float ping-pong buffer, stepped twice a frame with a little viscosity to calm grid-scale chatter. A second pass adds eleven sine waves whose crests wander and stores the slope. A third walks the 11 by 11 slopes round each texel, moves each by slope times depth and sums a small Gaussian where it lands, which conserves light, so bright threads always have dimmer water beside them; very steep slopes saturate so they never throw light out of reach. The final pass refracts the view, meets the wall under the coping or the floor, and looks the light up where the sun's own refracted ray came through the surface, with the red, green and blue lookups a few millimetres apart. The ring is a torus marched above and below the waterline, and its shade falls on the floor along the same bent rays. Tile joints fade by pixel footprint before they can shimmer.",
      source: "src/effects/lido",
    },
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
      "A coast drawn live as a topographic map, contours creeping as the terrain shifts. Sweep the pointer over the sea and an island surfaces, ringed at once by new contours, then slowly wears away.",
    explanation: [
      { title: "Shape the land", body: "The terrain is five octaves of smooth noise, each drifting its own way so the land morphs rather than slides, tilted so the sea lies on the left, plus whatever the hand has raised." },
      { title: "Raise it by hand", body: "A small grid remembers how much the pointer has lifted each spot. The hand pushes up a broad mound along its path, and each frame the raised land slumps toward its neighbours and wears a little lower." },
      { title: "Draw the lines", body: "Contours are lines at every whole multiple of the interval. Each is antialiased by how fast the height changes across the pixel, so it stays a crisp single line on steep slopes and flat ones alike." },
      { title: "Chart the sea", body: "Below sea level the same trick draws water-lines, spaced by the square root of depth so they crowd the shore and spread out to sea, under a heavy coastline and a faint graticule." },
    ],
    rationale: {
      idea: "A survey map of a coast drawn live in contour lines, where your hand raises land out of the sea.",
      firstSeconds: "Calm and cartographic: pale blue sea with fine water-lines on the left, a coast of brown contours and hill shading on the right, and the whole map slowly shifting as ridges creep and the shoreline redraws itself.",
      interaction: "The pointer lifts the ground under it. Sweep over the sea and an island surfaces within a second, ringed by new contours and water-lines; draw a loop and you get an atoll with a lagoon. Left alone, what you raised slowly wears back into the sea.",
      headline: "The open sea on the left, pale blue with only faint water-lines and the graticule. On a phone the sea fills the bottom.",
      nearest: "Raking Light, the other landscape made of lines. There the lines are raked into stone and only show in low sun; here every line is a measured height, and you change the land itself rather than the light on it.",
      risks: "Contours of a coarse grid kink at every cell, so the raised land is read through a smooth cubic lookup. Lines must stay one pixel wide at any slope, so each is antialiased by its own screen derivative. It is five noise octaves a pixel and one small grid pass, so it stays cheap. A held pointer could build an endless spire, so lift falls off as the land gets high.",
    },
    technical: {
      insight: "A contour is a line at every whole multiple of height over interval, and dividing the distance to the nearest one by its screen derivative turns any height field into crisp, evenly weighted map lines for free.",
      pipeline: [
        "cpu · pointer stroke, harder the faster it sweeps and never joined across touches; land tilt from aspect so the sea sits under the headline",
        "fragment · raised-land grid on a capped rgba16float ping-pong: slump toward neighbours, exponential wear, Gaussian lift along the stroke that saturates with height",
        "fragment · drifting five-octave terrain plus the raised land through a cubic B-spline lookup; hypsometric tints and hill shading; contours, index contours, coastline and depth-spaced water-lines, each antialiased by its own derivative; graticule and paper",
      ],
      techniques: [
        "contour lines",
        "derivative antialiasing",
        "hypsometric tinting",
        "hill shading",
        "ping-pong simulation",
        "cubic B-spline filtering",
      ],
      notes:
        "Height is the sum of a drifting terrain and a hand-raised layer. The terrain is five octaves of quintic value noise, each rotated and offset, and each drifting in its own direction at its own speed, so ridges creep and change shape; a linear tilt pushes the land to the right of wide screens and the top of narrow ones. The raised layer lives in an rgba16float ping-pong grid capped at 512 pixels on its long edge. Each frame it mixes toward the mean of its neighbours, decays exponentially, and gains a Gaussian mound along the segment the pointer covered, scaled by speed and by how far the spot still is from a cap. The present pass reads it with a four-tap cubic B-spline so its contours are smooth curves. Every line is the same function: the distance from height over spacing to the nearest whole number, divided by fwidth of that same quantity and pushed through a smoothstep, which keeps lines a fixed number of pixels wide whatever the slope. Contours use the interval, index contours five intervals, the coastline height itself, and water-lines the square root of depth, so they crowd the shore. Land takes pale hypsometric tints, green through tan to near white, and is shaded by its screen-space gradient against light from the upper left.",
      source: "src/effects/survey",
    },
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
      "Five tiers of red and amber votive glasses burning in a dark chapel. Sweep past and the flames bow, gutter and go out in smoke; hold still by a cold one and it takes light again.",
    explanation: [
      { title: "Move the air", body: "The pointer's speed is air, felt by each flame it passes. It pushes the flame on its own underdamped spring, so it bows, overshoots and sways back, and a hard sweep puts it out." },
      { title: "Fill the glasses", body: "Each glass is a small stack of layers: the far wall, wax with a bright pool on top, a wick, the flame and the fluted front wall that bends it, stained by the colour of the glass." },
      { title: "Light the chapel", body: "Nothing else lights the scene. Every candle adds to the shelf in front of it, the riser behind it and the glasses either side, so blowing out a row darkens its corner of the room." },
      { title: "Pass it on", body: "Hold still and what stands near your hand lights. Leave the stand alone and burning candles lean over and relight their dark neighbours, one at a time." },
    ],
    rationale: {
      idea: "Rows of votive candles in a dark chapel that you can blow out with a sweep of the hand and light again by holding still.",
      firstSeconds: "Red and amber glass glowing in tiers out of the dark, dozens of small flames each swaying a little differently, with soft discs of other candles far down the aisle.",
      interaction: "Moving the pointer moves the air. A slow pass makes the flames bow one after another; a quick one snuffs a whole path and leaves threads of smoke with an ember under each. Hold still and they take light from your hand.",
      headline: "The lower left, where the nearest glasses have not been lit yet and stand dark against the shelf. On a phone, the dark wall above.",
      nearest: "Lantern Night, the other crowd of small flames. Lanterns drift away over open water and are let go; these stand still in a room, and what you change is which of them burn.",
      risks: "Fire can look cheap, so the flames sit inside thick coloured glass with wax and soot around them. A repeated cup reads as clip art, so size, colour, wax level and flame height vary and only some are lit. Blowing them all out would leave a black page, so neighbours always relight.",
    },
    technical: {
      insight: "A scene lit only by its flames needs no lights at all: one brightness and one lean per candle, sent up as a small array, drive every glow, streak and reflection in the picture.",
      pipeline: [
        "cpu · 75 candles, each with a damped spring for its lean, brightness, flicker and smoke; pointer velocity as air, sweeping out, holding lights, neighbours relight; idle draughts",
        "fragment · five tiers back to front, each with a shelf, riser and mirrored glasses; layered glass, wax, wick and flame; chapel wall, window and bokeh behind; embers, smoke and warm haze; filmic tonemap",
      ],
      techniques: [
        "per-candle springs",
        "layered glass shading",
        "procedural flame",
        "subsurface glow",
        "planar reflection",
        "depth-of-field by tier",
        "filmic tonemapping",
      ],
      notes:
        "The stand is five rows of fifteen candles. The CPU keeps lean, brightness, flicker and smoke for each and sends them as two uniform arrays. The pointer's velocity becomes air at each flame, falling off with distance; it drives the lean on an underdamped spring, raises the flicker, and above a threshold puts the flame out and starts its smoke. Holding near a cold wick lights it, and a dark candle with burning neighbours is relit after a while. In the shader each pixel visits the tiers from back to front. A tier is a brass shelf with a rolled lip and a pierced frieze, then the glasses that stand on it, first upside down in the polish and then upright. A glass is composed in layers: inside wall, wax block with light sinking down it, melt pool, wick, flame seen through flutes, soot, streaks from the flames either side, a crescent of light in the thick foot and the elliptical mouth. Each tier has its own blur, so the third is sharp and the nearest is soft.",
      source: "src/effects/vigil",
    },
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
      "Barley, wheat, brome and poppies with the sun going down behind them, and gusts rolling across the field. Trail the pointer through it and the blades part around your hand, then spring back in a wave.",
    explanation: [
      { title: "Plant the rows", body: "Five rows, from short and dense under the hills to tall stems on the near bank. Each pixel only looks at the handful of blades nearest it in each row, picked by hashing which slot along the row it falls in." },
      { title: "Bend each blade", body: "A blade bends as a curve that leans more toward its tip. Its bend is the wind, a steady lean plus swells and gust fronts that roll across the field, plus whatever the hand has pushed it." },
      { title: "Remember the hand", body: "A strip of springs per row, 384 across, holds how far the grass there is pushed and how fast it is moving. The hand drags them the way it moves and parts them around it; each springs back with a little overshoot." },
      { title: "Light from behind", body: "The sun is low and behind the field, so the light comes through every leaf, husk and petal, strongest near the sun, and distant rows sink into warm haze." },
    ],
    rationale: {
      idea: "A field of tall grass at golden hour that you can run your hand through.",
      firstSeconds: "Warm and quiet: a low sun on the hills, light through every blade and ear of barley, a few poppies burning red, and gusts rolling across the field with seeds drifting in them.",
      interaction: "The pointer is a hand trailing through the grass. Blades it passes are dragged along and parted around it, then spring back and sway past upright, so a sweep leaves a wave travelling through the field behind you.",
      headline: "The clear evening sky over the left half. Down in the lower left the foreground grass is near-black shadow, so pale type reads cleanly over it too.",
      nearest: "Windwall, the other field of things that bend in the wind. Windwall is a rigid metal facade of hinged fins; here every blade is a soft curve that springs back on its own, lit from behind by a setting sun.",
      risks: "Testing every blade at every pixel would be slow, so each pixel checks only the nearest few in each of five rows. Per-blade physics would be heavy, so the hand's effect lives in a tiny 384 by 5 strip of springs. Flat silhouettes can look like clip art, so leaves taper and glow, ears are built husk by husk in three kinds, and no two poppies hold themselves the same way.",
    },
    technical: {
      insight: "Grass only needs physics where a hand has been, and a strip of springs per row, sampled at each blade's root, gives every blade a memory of the hand for the cost of a texture lookup.",
      pipeline: [
        "cpu · pointer position and smoothed velocity in screen heights; sun placed low and right of centre",
        "fragment × 2 · spring strips, 384 by 5 rgba16float ping-pong: bend and velocity per column and row, driven by the hand's velocity and a parting push where the hand is among that row's blades",
        "fragment · golden-hour sky, lit cloud and four hazy wooded ridges; five rows back to front, each testing its nearest hashed stems with wind plus spring bend and quadratic lean: tapered leaves, ears of barley, wheat and brome, poppies; light through them, haze, drifting seeds; filmic tonemap",
      ],
      techniques: [
        "procedural grass",
        "damped springs",
        "ping-pong simulation",
        "backlighting",
        "aerial perspective",
        "spatial hashing",
      ],
      notes:
        "Rows are defined once in a shared WGSL module: ground height, blade height, spacing and width all grow from back to front. For each row a pixel walks back down the bend to the slot its blade would be rooted in and tests the slots around it; each stem's root jitter, height, droop and whether it carries an ear or a poppy come from hashes of its slot and row. No blade may lean further than the slots its neighbours search, or it would be cut off in mid air. The bend is the wind at the root, a steady lean plus two travelling swells and a gust front that sweeps the field every few seconds, plus the spring value at the root read from the strip texture and smoothed along the row. The blade's centreline leans by bend times height times the square of the distance up the blade, and the pixel's horizontal distance to it is divided by the slope's length so bent blades keep their width. Coverage is antialiased over a pixel. The strips are stepped twice a frame as damped springs with low damping; the hand applies a force proportional to its horizontal velocity plus a push away from its own x, weighted by a Gaussian in x and by whether its height falls between that row's roots and tips. Shading is light coming through: each leaf runs from green at the foot to straw at the tip and brightens toward the sun, with one half a step lighter than the other. An ear is built from husks in ranks, each bright at its thin rim: barley packed with long bristles, wheat short and fat, brome hung out loose on threads.",
      source: "src/effects/meadow",
    },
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
      "A dark beach where the plankton flash blue, so every breaker lights up along its lip and the swash carries the glow up the sand. Move over the water and you leave a trail of blue sparks.",
    explanation: [
      { title: "Stand on the beach", body: "The camera stands a step up the sand looking out to sea, so every pixel below the horizon maps to a point on the ground, from the sand at your feet to the far water." },
      { title: "Roll the waves in", body: "Four waves take turns. Each crest travels in, rises and breaks, then runs up the sand as swash at exactly the speed it arrived, slows to a stop and drains back, so the motion never jumps." },
      { title: "Break them at the peaks", body: "No wave is level: it has peaks and low shoulders. The peaks trip on the bottom first, spill, and the break runs out along the shoulders, so there is dark, glassy face next to tumbling white water. Each view ray is walked along the ground until it runs into that surface." },
      { title: "Remember the light", body: "A small texture holds how brightly the water glows, how wet the sand is, and the pointer's own trail. Each frame the glow fades, rides up and down with the swash, and is topped up wherever a wave breaks or the pointer moves." },
      { title: "Make it sparkle", body: "The glow is drawn as a soft haze plus single points of light: a fine grid of plankton, each with its own threshold, lights once the glow there is high enough and twinkles. Two turned grids keep the sparks from lining up." },
    ],
    rationale: {
      idea: "A beach at night where the breaking surf glows blue, and so does your touch.",
      firstSeconds: "The Milky Way over a black sea and one lit window on the headland, and a dark swell rearing up that spills at its peaks, rolls in as a step of electric blue foam and washes light up the sand.",
      interaction: "The pointer stirs the water, and the plankton answer instantly with a trail of blue sparks that brightens the faster you move, drifts with the swash and fades over a couple of seconds. On wet sand a touch makes the stranded plankton sparkle, the way footsteps glow on a real bioluminescent beach.",
      headline: "The dark sand across the bottom third, the lower left included, and the starry sky above the horizon, both dim and nearly flat.",
      nearest: "Lido, the other water you touch. Lido is a sunlit pool seen from above whose caustics bend around a fingertip wake; here it is night at the shore, the sea is black until it is disturbed, and the light comes from the water itself.",
      risks: "Waves that stop and restart would look mechanical, so the crest arrives at the speed the swash leaves with and the swash slows evenly. Glow that lingers too long turns into a blue wash, so surf light fades in under a second and only the pointer trail lasts longer. Smooth glow would look like paint, so it is torn into foam lace and broken into sparks that must not line up at 1:1. It is one small sim pass, a four-row strip for the crests and one picture pass.",
    },
    technical: {
      insight: "The sim only needs to hold a soft field of how much light there is; the sparkle that makes it read as living plankton is added at full resolution by thresholding that field per grid cell.",
      pipeline: [
        "cpu · pointer projected onto the ground, its segment since the last frame and smoothed speed; horizon height for wide or tall screens",
        "fragment · glow state, up to 560 px on the long edge, rgba16float ping-pong in screen space but worked out on the ground: surf glow, sand wetness and pointer trail, carried back along the swash and the pointer's drag, decayed, set off behind breaking fronts and along the pointer segment",
        "fragment · a strip with one texel per column and one row per wave: where the crest crosses that column, how high it stands and how hard it breaks",
        "fragment · Milky Way and stars, headland, sand, wet sand mirroring the sky, rays run into four waves with glassy face and tumbling white water, foam patches, glow haze plus two rotated spark grids, filmic tonemap",
      ],
      techniques: [
        "ground-plane projection",
        "semi-Lagrangian advection",
        "ping-pong simulation",
        "analytic swash",
        "threshold sparkle",
        "shared WGSL module",
      ],
      notes:
        "The camera is one unit above the sand with a focal length of one, so a pixel's height below the horizon gives the ground distance directly and its offset from centre gives the sideways position. The shore lives in a shared WGSL module used by both passes. Distance out to sea is measured from a waterline 3.3 units ahead that wanders with two sines. Each of four waves has a phase that bends its crest its own way along the beach. For the first 70 percent of a cycle the crest travels in from 17 units out on a curve that slows it but arrives at exactly the speed the swash sets off with: twice the run-up height over the run-up time. The swash then decelerates evenly to the top of its run and drains back on a smoothstep, so position and speed are both continuous. How high a wave stands varies along it, and so does how far in it breaks: peaks go first. An unbroken swell is a smooth hill; as it breaks its front turns into a blunt step covered in heads of foam, three octaves of creased noise that both displace the surface and shade it. The picture walks each view ray over the ground against that surface and closes in where the ray first dips under it, so near waves cover far ones by themselves. The sim traces each texel back along the swash speed and the pointer's drag on the ground and reprojects, so glow rides with the water. Surf glow decays in a third of a second on sand and under a second in water; the pointer trail sits in its own channel and lasts about twice as long. Sparks come from two rotated grids, about 3 and 5 pixels across, each cell holding a plankton with a random threshold and twinkle rate.",
      source: "src/effects/noctiluca",
    },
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
      "A glazed bowl turns slowly on red lacquer, broken and mended with gold. Touch near a crack and molten gold runs out along it; press and a flood of it races through every break.",
    explanation: [
      { title: "Throw the bowl", body: "The bowl is a cap cut from a hollow ball of clay, a touch out of round, marched from a camera leaning over it. The glaze ran while it was hot: thin and rusty on the lip, sea green down the wall, deep blue in the well." },
      { title: "Break it", body: "The fractures are the edges of a warped Voronoi pattern drawn on the glaze laid flat, with about a third of the edges left whole, so the breaks wander, branch and dead-end, and carry on over the rim." },
      { title: "Let the gold run", body: "A texture marks which texels lie on a fracture. Each step, gold moves one texel along the fracture from its richest neighbour, losing a little, so a pour runs a fair way and then stops." },
      { title: "Fit the shards", body: "No mended bowl is quite true. Every shard sits at its own small angle, so the window's reflection breaks where it crosses a seam." },
    ],
    rationale: {
      idea: "A broken bowl you mend with liquid gold.",
      firstSeconds: "A sea-green bowl fills the right of a red lacquer table, a window lying broken across its shards, and molten gold is already running out along the breaks that are still open.",
      interaction: "Touch near any crack and gold pours from your fingertip and runs off along the network, into branches you cannot see until the gold finds them. Press and the bowl rocks under your hand while a glowing front of melt spreads through every seam and cools.",
      headline: "The bare red lacquer on the left, all the way down to the lower left.",
      nearest: "Ebru, the other craft you do with your hands on a surface. There every touch adds colour and moves the pattern; here the pattern is already in the clay, and the gold only finds it.",
      risks: "A plain Voronoi grid reads as tiles, so the pattern is warped and a third of its edges are left unbroken. Gold as a smooth tube reads as plastic, so the seams are low, uneven ridges with a burnished grain. Gold that only ever builds up would end the story, so it sinks back over a minute and leaves cracks to fill again.",
    },
    technical: {
      insight: "Gold only has to move one texel at a time along a precomputed one-texel line, which turns a flowing liquid into a cheap max over eight neighbours.",
      pipeline: [
        "fragment, once at the start · fracture mask on the bowl's flattened glaze: texels within about one texel of a warped Voronoi edge",
        "fragment × 3 · gold flow on a 640 px grid, rgba16float ping-pong: gold taken from the richest fracture neighbour minus a loss per texel, heat for fresh gold, pours from the pointer, a press and the bowl's own drip, slow fade",
        "fragment · bowl marched as a signed distance, run and pooled glaze, crazing, window reflection tilted per shard, gold ridge, molten heat; red lacquer with the bowl's soft shadow and marched reflection; filmic tonemap",
        "fragment · edge filter",
      ],
      techniques: [
        "sphere tracing",
        "Voronoi edge distance",
        "domain warping",
        "cellular flow along a mask",
        "analytic self-occlusion",
        "soft shadows",
        "Fresnel reflection",
      ],
      notes:
        "Everything drawn on the bowl lives on its plan: direction round the bowl, and distance measured along the clay, with 1 at the rim. The fractures, the crazing, the glaze and the gold simulation all share those coordinates, so the network stays put while the bowl turns and rocks, and the grid never depends on the screen. The bowl is marched as a hollow ball cut open, with a foot. Light into the well is analytic: a ray toward the window is followed up to the level of the rim and tested against the opening, and the same test tells a reflection whether it sees the room or the other wall. On the CPU the pointer's ray is met with the same ball and turned back into plan coordinates. A press starts a front that grows from the hand; gold behind it is full and the last stretch glows. The table marches one reflected ray toward the bowl, so it stands on its own mirror image.",
      source: "src/effects/kintsugi",
    },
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
      "Steel bridges over a gilt plate, blued screws, rubies and a balance swinging in a gold case. The pointer is a lamp, and every finish lights up as it passes. Drag to wind.",
    explanation: [
      { title: "Finish every surface", body: "The plate is covered in small overlapping swirls, the bridges carry straight bands, the ratchet wheel is grained in rays. Each finish has its own direction, so each answers the lamp in its own way." },
      { title: "Make it run", body: "The balance swings, the lever tips and lets the escape wheel through one tooth at a time, and the wheels behind it turn at the ratios their teeth demand." },
      { title: "Hold a lamp to it", body: "Your pointer is the light. Highlights run across the grain, bevels flash and shadows swing round under every bridge." },
    ],
    rationale: {
      idea: "The back of a fine mechanical watch at arm's length, running, with your hand as the watchmaker's lamp.",
      firstSeconds: "Precise and warm: brushed steel over a gilt plate, blue screws, a gold balance beating at the right, and a highlight drifting across it all.",
      interaction: "The lamp shows what the finishing is for. Sweep it and bands of light run through the stripes; drag and the ratchet wheel turns and the balance swings wider.",
      headline: "The dark outside the case in the lower left; on a phone, the dark below it.",
      nearest: "Side A, the other machine you light yourself. That is one big disc; this is a hundred small parts, each finished differently.",
      risks: "Metal looks fake without contrast, so the room is dark with one window in it. Fine grain could shimmer, so it fades out below a pixel.",
    },
    technical: {
      insight: "Metal is recognised by the direction of its scratches: change only that and the same grey becomes satin, sunburst or mother of pearl.",
      pipeline: [
        "cpu · balance, lever, escape wheel and train timing, winding from drags, lamp on a spring",
        "single pass · parts as distance fields stacked by height, per-layer shadows from the lamp, anisotropic highlights, polished bevels, gold case ring",
      ],
      techniques: [
        "signed distance fields",
        "anisotropic highlights",
        "angular folding for teeth",
        "per-layer shadows",
        "rotational motion blur",
      ],
      notes:
        "Gear teeth come from folding the angle into one sector. Every layer has a height, and its shadow on the one below is its own distance field read a little way toward the lamp. The brushed highlight is a power of the sine between the grain and the half vector; bevels mirror a dark room with one paned window. The balance is smeared over the angle it covers in one frame.",
      source: "src/effects/calibre",
    },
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
      "A bamboo brush full of ink stands over a sheet of washi. Press and drag and it paints: slow is wide and wet, fast splits into flying white. Left alone it paints an ensō, one breath, one circle.",
    explanation: [
      { title: "Load the brush", body: "The brush carries a store of ink. It presses harder when the hand is slow, runs dry along the stroke, and every clump of hair gives out at its own moment." },
      { title: "Let the paper drink", body: "Water runs along the fibres and carries ink with it. It settles faster at the drying edge, which leaves the darker rim of a real wash." },
      { title: "Stand the brush on it", body: "The brush you see is the one that paints: it leans, bends its tip under pressure and throws its shadow on the sheet." },
    ],
    rationale: {
      idea: "One ensō painted in front of you, and then the brush is yours.",
      firstSeconds: "The brush comes down and sweeps one wide circle on warm paper, black and wet at the start, torn into dry streaks at the end.",
      interaction: "You feel the brush: slow down and it pools, flick and it breaks into bristles, and the ink goes on bleeding after you have lifted it.",
      headline: "Bare washi in the lower left. The circle sits to the right; on a phone it sits high.",
      nearest: "Ebru, the other wet craft. There colour floats and stays sharp; here black soaks in and cannot be undone.",
      risks: "A brush stroke made of thin parallel lines looks digital, so hairs clump and split by noise. The sim is small and the picture pass is one read of it.",
    },
    technical: {
      insight: "Dry brush is about where ink is missing: give every clump of hair its own moment to run out and a flat stroke turns into a gesture.",
      pipeline: [
        "pass 1 · ink state: wet pigment, settled pigment, water; diffusion along fibres, the brush stamped once a frame",
        "pass 2 · washi with fibres and raking light, ink tones and gloss, seal, and the brush with its shadow",
      ],
      techniques: [
        "ping-pong simulation",
        "anisotropic diffusion",
        "clumped bristle noise",
        "edge darkening",
        "raking light",
      ],
      notes:
        "Exchange between texels is pairwise and stays under the explicit diffusion limit, so ink never appears from nowhere. Permeability is baked into the sheet when it is laid. The stamp is a capsule from the last brush position to this one, cut by noise along the hair direction whose threshold rises as the load runs out.",
      source: "src/effects/enso",
    },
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
      "Paper lanterns climb from a still lake into the afterglow, and the water draws every light out into a broken column. Your pointer is warm air that carries them; press to let one go.",
    explanation: [
      { title: "Let them go", body: "Up to 44 near lanterns are moved one by one. Each rises at its own pace, sways, leans the way it is carried and shrinks as it drifts off." },
      { title: "Light the paper", body: "The flame hangs in the mouth and the paper glows by how near it is: straw at the fire, amber up the sides, ember red in the crown, with the seams and creases of the sheet showing." },
      { title: "Draw them out on the water", body: "Ripples tilt the lake a little. Seen this low, that slides the reflection up and down far more than sideways, so every light becomes a long broken streak." },
    ],
    rationale: {
      idea: "A lake festival at dusk: hundreds of paper lanterns leaving the water, and you are the air that carries them.",
      firstSeconds: "Afterglow behind three ranges of hills, a drift of tiny lights streaming up from the far shore, big paper lanterns glowing close by, all of it doubled in the lake.",
      interaction: "Move and the lanterns near your hand go with you, leaning into it. Press and one lights under your finger and climbs away; hold for a stream of them.",
      headline: "The dark near water in the lower left, where only thin reflections reach.",
      nearest: "Vigil, the other flame, is one candle indoors. This is a whole sky of them over open water.",
      risks: "Hundreds of lights turn to noise if they are spread evenly, so they gather into drifts. Each near lantern is skipped outside a small box round it, and resolution is capped.",
    },
    technical: {
      insight: "A crowd needs only a few individuals: 44 real lanterns in front of a drifting field of sparks reads as thousands.",
      pipeline: [
        "cpu · up to 44 lanterns: rise, sway, lean, drift, pointer air and releases, sorted far to near",
        "single pass · afterglow sky with lit cloud bars, three ranges with mist, hashed drifts of far lanterns, near lanterns lit from the flame, all of it read again through the ripples of the lake",
      ],
      techniques: [
        "uniform arrays",
        "distance fields",
        "distance-lit translucency",
        "hashed particle layers",
        "planar reflection",
      ],
      notes:
        "A lantern is a barrel profile whose light falls with the square of the distance to the flame, tinted along that falloff, with seams at even angles round the body. The far field is three layers of cells whose fill follows a slow noise, so lanterns travel in groups. The lake reads the sky at the mirrored height, displaced mostly vertically by two scales of ripple packed closer toward the shore, twice per pixel; each near lantern is mirrored about the water directly under it.",
      source: "src/effects/lanterns",
    },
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
      "Paint floating on a dark tray, marbled the Turkish way into rings, stripes and chevrons with razor sharp edges. Press to drop paint, and drag to pull a stylus through it.",
    explanation: [
      { title: "Every move is a map", body: "A drop of paint pushes everything around it outward without changing its area, and a stylus or comb slides the paint near it along its line. Both are exact formulas, so the tray is kept as a list of moves rather than a grid of paint." },
      { title: "Walk the list backwards", body: "For each pixel the moves are undone from newest to oldest. If the point lands inside a drop, that is its colour; otherwise it carries on, and past the oldest move it reads the tray as it was last baked." },
      { title: "Sharp at any stretch", body: "While undoing the moves, the pixel also keeps track of how much each move stretched and squeezed the space around it. That tells it exactly how many pixels wide a drop's edge is where it lands, so even edges combed hair thin are smooth." },
      { title: "Keep the list short", body: "Moves that have stopped changing are baked into a texture now and then, and the tray is only drawn again when something moves. When the pattern is still, each frame just shows it as a wet skin: borders between colours stand a hair proud and catch the window's light." },
    ],
    rationale: {
      idea: "Turkish paper marbling: drop paint on water and pull a stylus through it, with edges that stay crisp however far you comb.",
      firstSeconds: "A dark tray already marbled into rings and fine stripes of cream, oxblood, ochre and indigo, and a wide comb is being drawn down through it, bending the stripes into waves, before three small flowers are laid and pulled into tulips.",
      interaction: "Press and a drop of paint lands under your hand, pushing every ring around it outward; hold and it keeps spreading. Drag and you pull a stylus through the paint, dragging the rings into feathers and teardrops behind it. Nothing you do blurs, because every move is exact.",
      headline: "The lower left: the unseen hand drops its paint away from it so the dark size shows there, and the tray darkens toward that corner.",
      nearest: "Ink, where you drag through a fluid and colour curls. Ink is a soft, diffusing fluid simulation; Ebru never diffuses, it folds crisp flat colours into patterns, and pressing adds paint as well as moving it.",
      risks: "Replaying many moves for every pixel could be slow, so finished moves are baked into a texture, the list is capped at 40, and the tray is only redrawn while something is moving. A bake resamples the paint once, which could soften it, so only moves that have stopped are baked, and squeezed areas average over the pixel's footprint. A drag with too long a stylus step could fold the paint over itself, so each stroke's push ramps in and out over at least its own length.",
    },
    technical: {
      insight: "Marbling moves are invertible formulas, so the paint never has to be simulated: undo the moves per pixel and the pattern is exact at any resolution.",
      pipeline: [
        "fragment · bake, when the list is long: replay the oldest finished moves over the last bake into an rgba8 texture",
        "fragment · tray, only when a move changes: undo up to 40 moves per pixel, carrying the 2x2 Jacobian for antialiased drop edges and footprint-averaged reads of the bake",
        "fragment · picture: the paint as a wet skin whose borders catch the light, a paned window mirrored in it, a steel stylus with its shadow and its image, and the paper strip that skims it",
      ],
      techniques: [
        "inverse mapping",
        "analytic Jacobians",
        "exact antialiasing",
        "baking",
        "redraw on change",
      ],
      notes:
        "A drop of radius r at c maps a point at offset v to c + v sqrt(1 - r²/|v|²) when undone, which keeps area, so a drop dropped into rings squeezes them into fine bands. A stroke from a to b slides points along its direction by 0.85 of its length times exp(-d/w) across it and a ramp along it that rises and falls over at least the stroke's length, so the push never folds the paint. A comb is a row of tines across the whole tray, shaped by a raised cosine, with a front that moves along it. A pixel whose edge coverage is partial blends the drop's colour with whatever lies beyond it. Moves are baked sixteen at a time once 28 are kept.",
      source: "src/effects/ebru",
    },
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
      "Blue hour over a wet avenue: brick and glass fronts, lit shops, traffic. A fast lens keeps one distance sharp and melts the rest into bokeh. Point at anything and it pulls focus there.",
    explanation: [
      { title: "Build the avenue", body: "Buildings, windows, shops, lamps and cars all stand at real distances from a balcony fourteen metres up." },
      { title: "Put a lens in front", body: "Whatever is off the focal distance spreads into a disc the shape of the aperture, with the bright rim and the clipped, lemon-shaped discs of a real fast lens toward the edge." },
      { title: "Wet the road", body: "The road mirrors the fronts and the lamps, seen from below the surface and shaken by the texture of the asphalt." },
    ],
    rationale: {
      idea: "A cinema focus pull down a rainy avenue, and you are the focus puller.",
      firstSeconds: "Big soft discs of string light hang over a whole city of colour, then the lens racks and the street snaps into detail.",
      interaction: "Point at a taxi, a far tower or the bulbs in front of you and the lens goes there, with the small breath and settle of a real one.",
      headline: "The dark balcony ledge along the bottom.",
      nearest: "Snow Globe also blurs its background, as a setting. Here the blur is the subject.",
      risks: "Blur is expensive if done by brute force, so lights are gathered along their rows, the still street is kept until the focus moves, and it is drawn smaller while the lens is racking.",
    },
    technical: {
      insight: "Along a straight row of lamps, screen position is linear in one over distance, and so is blur, which turns finding the lights that reach a pixel into a short range check.",
      pipeline: [
        "pass 1 · still street: dusk sky, facades, shops, wet road, lamps, each spread by its circle of confusion; redrawn only while focus moves",
        "pass 2 · traffic, signals, string lights and beams through the same lens, film shoulder, vignette",
      ],
      techniques: [
        "circle of confusion",
        "gathered bokeh",
        "DDA over building fronts",
        "mirrored tracing for wet asphalt",
        "critically damped focus",
      ],
      notes:
        "The lens follows a critically damped spring in diopters toward the depth under the pointer. Facades are walked per frontage, windows are box filtered by the blur so they never alias, and reflections trace the same fronts from minus the camera height with jittered samples. While the lens racks the still pass runs at 62 percent size; the sharp one lands with the focus.",
      source: "src/effects/focus",
    },
    accent: "#ffb15c",
    controls: [
      ctl("aperture", "Aperture", 0.3, 1.6, 0.01, 1),
      ctl("exposure", "Exposure", 0.4, 2, 0.01, 1),
    ],
    create: (setup) => createFocus(setup, { still: focusStill, lens: focusLens, glow: focusGlow }),
  },
  {
    id: "koi",
    // A full pond picture with ten fish per pixel; capped so laptop GPUs stay calm.
    maxDpr: 1.25,
    name: "Koi",
    published: "2026-11-24",
    category: "Pond",
    tagline: "A garden pond seen from above, and the koi come to your hand.",
    summary:
      "Looking down into a sunlit garden pond, koi of many varieties gliding over river stones. Hold still and the nearest fish come to look, move fast and they scatter, press to scatter food.",
    explanation: [
      { title: "A head and a spine", body: "Each koi is a head that steers and ten points that follow it at fixed spacing, so the body bends along the path it swam. A travelling wave added on top, growing toward the tail and faster when the fish hurries, makes it swim rather than slide." },
      { title: "Simple wants, added up", body: "Every fish adds up a few pulls: a slow wander, the nearest food, a quiet hand to look at, a quick hand to flee, room from the others and the pond's edges. Turning is limited, so they arc rather than snap." },
      { title: "Ripples on a grid", body: "The water height lives on a small grid that runs the wave equation every frame. Your hand, landing food, a gulping fish and shallow swimmers all push dents into it, and the rings spread, reflect and fade." },
      { title: "Seen through moving water", body: "The slope of the ripples bends the view of the stones and fish below, focuses sunlight into caustics, and tilts the reflection of sky and trees, which grows stronger at a glancing angle." },
    ],
    rationale: {
      idea: "A sunny koi pond seen from above, where the fish come to a still hand, flee a quick one and race for food.",
      firstSeconds: "Bright water over pale stones with sunlight dancing on them, and a handful of red, white, gold and black koi gliding in slow arcs, bodies flexing; a few seconds in a pinch of food lands, rings spread and the fish swing round to gulp at it.",
      interaction: "The fish read your hand the way real koi read a person at the edge: hold still and the nearest drift over to look, move fast and they bolt, press and food lands where you pressed and they all race for it. Every move leaves ripples that bend the whole picture.",
      headline: "The lower left: the fish steer away from it on wide screens and the water there is calm stones and shade.",
      nearest: "Lido, also water seen from above with ripples and caustics. Lido is an empty pool about light; here the water is a stage for living fish that respond to you.",
      risks: "Fish drawn as ovals would look cheap, so they have tapered bodies with heads, forked tails, trailing fins, real variety patterns, scales and a sheen, and they bend along a spine. Flocks can look mechanical, so each fish has its own wander, speed and depth. Ten detailed fish per pixel could be slow, so each fish is skipped outside its bounds and the effect is capped at 1.25x pixel density.",
    },
    technical: {
      insight: "A believable fish is mostly in the spine: a head that steers plus points that follow at fixed spacing gives bending for free, and a travelling wave on top turns gliding into swimming.",
      pipeline: [
        "fragment · ripple height on a rgba16float grid of 480 on its long edge, the wave equation with damping, dents from the hand, food, gulps and shallow fish",
        "fragment · pond: refracted stones, weed and caustics, shadows of fish and leaves, koi with fins, tail, variety patterns, rows of scales and depth tint, fish shading the ones below them, sky and canopy reflection with fresnel, glints, lily pads and flowers, ginkgo leaves and food",
        "cpu · ten-point spines, steering from wander, food, the hand, separation and the edges; food, gulps and drifting leaves",
      ],
      techniques: [
        "follow-the-leader spines",
        "steering behaviours",
        "wave equation ripples",
        "refraction",
        "caustics",
        "fresnel reflection",
      ],
      notes:
        "Nine fish on wide screens and six on phones, each with ten spine points; turn rate limited and speeds between slow cruise and a dash. The ripple step is twice the height minus the last, plus 0.24 times the Laplacian, times 0.986. Food lands four pellets at a time, auto-fed every 16 to 24 seconds when nobody is there. Fish deeper down are bluer, softer and fainter.",
      source: "src/effects/koi",
    },
    accent: "#e8552a",
    controls: [
      ctl("light", "Sunlight", 0.3, 1.6, 0.01, 1),
      ctl("ripples", "Ripples", 0.3, 2, 0.01, 1),
    ],
    create: (setup) => createKoi(setup, { water: koiWater, pond: koiPond }),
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
      "A record turning on a walnut deck under one warm lamp, its grooves throwing back a bow tie of light. Move to lean in and swing the light; press the record to hold it or drag to scratch. The keys and pitch fader work.",
    explanation: [
      { title: "Light off the grooves", body: "The grooves are tiny concentric ridges, so they only reflect the lamp where the direction halfway between the lamp and your eye is square to them. That happens along the line through the spindle toward the lamp, which is why a record shows a bow tie of light that stays put while the record turns under it." },
      { title: "A rainbow from a grating", body: "Grooves a tenth of a millimetre apart split light by wavelength, like a CD. Either side of the white streak each colour peaks at a slightly different angle, so the light fringes into faint red, green and blue." },
      { title: "What turns, and what does not", body: "The light is fixed to the lamp and your eye, so the turning shows in what the record carries: the label's print, dust that glints as it passes, and fine scratches that flash only when they cross square to the light." },
      { title: "A hand on the record", body: "While you press, the record turns exactly as far as your hand goes around the spindle, so you can hold it still or drag it back. Let go and the motor pulls it back up to speed in about half a second." },
      { title: "A sound one turn long", body: "The surface noise is one revolution of hiss, ticks and a deeper scratch, looped and played at the platter's own speed. So it slows with the brake, drops in pitch when you hold the record, and spins up with the motor, and the big tick comes round once a turn, as a real scratch does." },
    ],
    rationale: {
      idea: "A record turning under a still lamp, where the grooves light up in a bow tie that swings as you lean in, and a press puts your hand on the vinyl.",
      firstSeconds: "A walnut deck from above with a black record turning, a white bow tie of light across its grooves fringed with faint colour, the label turning, dust glinting, and the light shifting gently as if someone were standing over it.",
      interaction: "Your hand is your head over the deck: move and the bow tie swings across the grooves exactly as it does when you lean over a real record; pressing on the record grabs it, and dragging scratches it back and forth until you let go and it spins back up. The keys and pitch fader work as on a real deck, and once you touch it you hear every change of speed.",
      headline: "The lower left: bare walnut plinth beside the platter, lit only softly.",
      nearest: "Calibre, also a precise machine under a lamp. Calibre is a watch movement where the pointer is the lamp; here the lamp stays put and the pointer is your viewpoint, the light on the grooves is the subject, and the hand can stop and throw the record.",
      risks: "A record drawn as a flat black disc would look cheap, so it carries grooves, track gaps, run-out, matrix number, rolled lip, label print, dust and scratches, and the deck hardware is shaded as machined metal and plastic: chamfered keys, a brushed pitch plate, turned and knurled knobs, chrome reflecting the room. The rainbow could look like a filter, so it is faint and tied to the white streak. All of it is one pass with no textures, capped at 1.25x pixel density.",
    },
    technical: {
      insight: "A record's sheen is anisotropic: grooves reflect only where the half vector is perpendicular to the circumferential tangent, so dot(T, H) alone draws the bow tie, and offsetting it per wavelength draws the diffraction.",
      pipeline: [
        "fragment · one pass: flat-sawn walnut plinth, its year rings standing in tall arches with pores and a curl that shimmers as you move, under a satin lacquer reflecting the room, chamfered keys with legends, brushed pitch plate with scale and fader, turned platter rim with strobe dots, the record (anisotropic groove light with diffraction fringes, glossy smooth bands, dust and scratches turning with it, printed label), and the tonearm parts as capsules and rounded boxes, metal shaded by reflecting a room of dark walls, the lamp's shade and a window, turned parts with a concentric-tool-mark streak, and soft shadows from the lamp",
        "cpu · record angle under motor torque or the hand, hit tests for the keys and pitch fader, the viewer's eye following the pointer or swaying gently, and the tonearm solved from the needle's radius",
        "audio · Web Audio, made in code: a one-revolution surface loop whose playback rate is the platter's speed, a band-passed noise voice for the hand, key clicks, and a gain kept alive frame by frame so it fades on its own when frames stop",
      ],
      techniques: [
        "anisotropic reflection",
        "diffraction grating colour",
        "signed distance parts",
        "projected soft shadows",
        "procedural wood grain",
        "environment reflections",
      ],
      notes:
        "The groove term is exp(-dot(T, H)^2 / w) with a narrow core and a broad skirt; the rainbow puts red, green and blue peaks at |dot(T, H)| of 0.105, 0.085 and 0.066, with a second order at twice those. A second, dimmer bow tie comes from a fixed window. The lamp sits 2.8 record radii up and to the upper left; the eye is 5 radii up and moves up to 1.8 radii sideways with the pointer, and every half vector uses the true direction to the eye. The needle radius is 0.74 of the record's, swaying by 0.004 with the angle; the tonearm is 1.15 radii from pivot to stylus and the headshell turns 0.4 radians in toward the spindle. The motor pulls the speed back with a rate of 4.5 per second and the brake with 3; pitch is plus or minus 8% with a centre detent. Sound starts only on the first press on the deck or on turning the sound toggle on, and its level is the square of Volume.",
      source: "src/effects/vinyl",
    },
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
      "A garden table under fresh snow at sunrise, with winterberries, two dry leaves and long blue shadows. Press and drag to write in it. It is still snowing, so your writing slowly fills back in.",
    explanation: [
      { title: "Lay the snow", body: "The snow is a depth kept in a texture. Your finger digs a rounded trench down to the wood and heaps what it moved along both sides." },
      { title: "Look across it", body: "The view is from someone standing at the table. Each pixel follows its line of sight down into the snow until it meets it." },
      { title: "Bring the sun up low", body: "A low sun rakes across it. Shadows turn blue, thin edges let light through, and single crystals flash as they catch it." },
    ],
    rationale: {
      idea: "An untouched table of snow on a winter morning, and the wish to write something in it.",
      firstSeconds: "Cold and bright: a clean white field, the shadow of a bare tree across it, red berries, a red shed far out of focus, and a finger nobody sees drawing a heart.",
      interaction: "You write with a fingertip and it behaves like snow: deep, with a ridge, blue inside. Then the weather takes it back.",
      headline: "The clean near snow in the lower left.",
      nearest: "Raking Light, also a surface you draw in. That is a keepsake pattern in gravel; this is a moment that disappears.",
      risks: "White on white goes flat, so the light is low and the shadows are blue. Only the snow near the hand changes, and the march through it is short.",
    },
    technical: {
      insight: "Snow is not white. It is warm where the sun lands, blue where it does not, and the line between them is the whole picture.",
      pipeline: [
        "pass 1 · snow depth: fingertip trench, ridges from a diffused dug-out amount, slow refill",
        "pass 2 · tree shadow, small",
        "pass 3 · ray met with the height field, sun shadow march, light through thin edges, glints, sprig, leaves, blurred garden, flakes",
      ],
      techniques: [
        "height field ray march",
        "ping-pong simulation",
        "diffused ridges",
        "subsurface tint",
        "crystal glints",
      ],
      notes:
        "The march takes eighteen steps and seven halvings. The ridge comes from a blurred copy of what was dug out, never from stamps, so strokes can cross without ribs. The tree is a grown set of 63 limbs cast along the sun, softer the higher the limb. Mirror-like glints are hashed per crystal and tested against the half vector.",
      source: "src/effects/snow",
    },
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
      "A Newton's cradle on a stone desk by a window, five steel balls that mirror the room and each other. Grab a ball on its arc, pull it back and let go. The knocks are real, and so is the sound.",
    explanation: [
      { title: "Swing them", body: "Five pendulums with real gravity. Where two meet they trade speeds one knock at a time, which is why one in sends one out and two in send two." },
      { title: "Trace every mirror", body: "Each look into a ball is followed as it bounces: window, wall, walnut, the next ball, and the window again inside that one." },
      { title: "Let the sun in", body: "Late sun comes through a paned window behind you and lays its panes over the desk, with the sharp shadow of the cradle through them." },
    ],
    rationale: {
      idea: "The best desk toy there is, in good light, and you may touch it.",
      firstSeconds: "Polished steel against deep green, warm panes of sun over a pale desk, and the first ball already on its way down.",
      interaction: "You take hold of a ball and feel its arc, shove the others with it, and let go. Each knock lands with its own clack once sound is on.",
      headline: "The bare sunlit desk in the lower left.",
      nearest: "Mobile, the other hanging thing. That turns slowly in the air; this keeps time.",
      risks: "Mirrors in mirrors can cost a lot, so rays stop after a few bounces and resolution is capped. A loud clack would annoy, so sound waits for a touch and can be muted.",
    },
    technical: {
      insight: "A cradle works because the knocks are not simultaneous: solve them in order from the side of the blow and momentum walks through the row by itself.",
      pipeline: [
        "cpu · five pendulums, sequential impulses swept from the side of the blow, grabbing on the arc, synthesised clacks",
        "single pass · exact ray intersections, up to four mirror bounces, area light shadows, paned sun, edge filter",
      ],
      techniques: [
        "analytic ray tracing",
        "sequential impulses",
        "recursive mirrors",
        "penumbra from disc overlap",
        "synthesised impact sound",
      ],
      notes:
        "Every ray is tone mapped before it is averaged, so a bright window reflected in one of a pair of samples does not leave a jagged edge. The lines are swept capsules with coverage from their width in pixels. Sunlight tests the window's panes along the sun direction from every hit, including those inside the mirrors.",
      source: "src/effects/cradle",
    },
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
      "A hanging mobile of enamelled plates in a white gallery, turning slowly and throwing two shadows on the wall. Sweep the pointer past to push it with air, or press a plate and drag to turn it.",
    explanation: [
      { title: "Balanced by weight", body: "Each arm carries a plate at one end and the rest of the chain at the other, and its hanging point sits exactly where the two balance. The weights come from the plates' sizes, so the long and short ends fall out the way a sculptor would find them, by balancing." },
      { title: "Turning in the air", body: "Every arm turns about its wire, slowed by its own weight spread along it and by the air. A sweep of the hand pushes on the plates near it, hardest on those turned broadside to the push, and each push also turns the arms above a little, so the whole piece answers." },
      { title: "Two lights, two shadows", body: "Each point on the wall looks back at both lamps past every plate and wire. Where a plate blocks a lamp the wall is in shadow, and the shadow's edge is blurred by how far the plate is from the wall compared with how far from the lamp, which is why shadows sharpen as plates swing close to the wall." },
    ],
    rationale: {
      idea: "A painted steel mobile hanging in a white gallery, turning slowly in the air, with two spotlights drawing its moving shadows on the wall, and your hand stirs the air.",
      firstSeconds: "Red, black, yellow and blue plates on fine black wire, already turning at different speeds, their crisp warm-lit shadows and faint cool second shadows sliding across the plaster.",
      interaction: "A sweep of the pointer moves the air, so the plates near your hand swing away and the push travels up the chain; press a plate and drag to turn it, and on release the piece finds a new balance of shapes and shadows.",
      headline: "The left of a wide screen, where the wall falls out of the spotlight into soft blue grey, and the top of a tall one above the arms.",
      nearest: "Windwall, the other kinetic piece. That is a facade of fins moved by wind as one surface; this is a single sculpture of balanced arms in a room, where each part turns on its own and the shadows on the wall are half the picture.",
      risks: "Flat shapes can look like clip art, so the plates are dished sheet steel under brushed enamel with a cut edge and a drilled hole, fall dark when seen from behind, and throw two shadows with true penumbrae. Plates and wires are exact intersections with coverage from their neighbours' rays rather than extra samples, so it is one cheap pass at full pixel density. Nothing can collide, because each arm hangs below the plates above it.",
    },
    technical: {
      insight: "A soft shadow from a round lamp needs no extra rays: where the shadow ray crosses a flat plate, the plate's outline distance against a penumbra of lamp radius times wall distance over lamp distance gives the edge.",
      pipeline: [
        "cpu · six arms balanced from the plates' areas, each with a heading, a turning speed and an inertia from the weights it carries; room air, the hand's air (pointer velocity, falling off with distance, scaled by how broadside a plate is, and passed up the chain at 0.35 per arm) and a hand on a plate turn them; the chain is laid out from the headings into 7 plates and 25 wires",
        "fragment · a rolled plaster wall and a waxed concrete floor that mirrors it, each lit by two spotlights with cones, looking back at both lamps past every plate (outline distance against a penumbra in the plate's plane) and every wire (thin occluder partial cover)",
        "fragment · plates as bent sheet steel with a real thickness on vertical planes, wires as round capsules with a turned eye at each end, each with coverage measured from the rays one pixel across and down, composited back to front over the room",
      ],
      techniques: [
        "analytic soft shadows",
        "rigid body rotation",
        "procedural shapes",
        "analytic antialiasing",
        "spotlights",
      ],
      notes:
        "Arms are 0.98 to 0.36 long; each lower arm hangs 2 b + 0.075 below the far end of the one above, so its plates clear the plate above it. The plates' masses are their half width times half height. Turning drag is 0.05 + 0.5 Air per second and the wire twists back with a torque of 0.004 I sin(phi - rest), which takes minutes. A press grabs the plate whose centre is within 1.1 of its half width, and drives its arm with a spring on the pointer's x. The warm lamp is 0.018 in radius at (-1.7, 2.7, 2.3), the cool one 0.1 at (1.6, 2.4, 3.0) at about a quarter of the brightness; the wall is 1.15 behind the piece.",
      source: "src/effects/mobile",
    },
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
      "Three tall windows of stained glass light a stone chapel. The sun comes through and lays them across a marble floor in colour, with beams in the dust. Move the sun; hold down to part the clouds.",
    explanation: [
      { title: "Lead the glass", body: "Each window is built from borders, medallions and small cut pieces, every piece with its own colour, thickness and streaks." },
      { title: "Ask where the sun is", body: "Every point on the floor, the pillar and in the air looks back toward the sun and takes the colour of the glass in the way." },
      { title: "Carve the stone", body: "Clustered shafts, capitals and mouldings frame the windows. The marble is worn to a satin, so nothing lies on it but the coloured light." },
    ],
    rationale: {
      idea: "A dark chapel at the moment the sun finds the window.",
      firstSeconds: "Deep blue and ruby glass blazing in a dark wall, and a long pool of the same colours lying over a chequered floor.",
      interaction: "The pointer is the sun: the picture on the floor slides, stretches and climbs the pillar. Hold and the clouds part and the whole room lifts.",
      headline: "The dark floor in the lower left, away from the coloured light.",
      nearest: "Prism, also coloured light thrown by glass. That is a study on a white table; this is a place.",
      risks: "Beams through dust are costly, so the air is sampled a few jittered times. Too much haze would grey the room, so it stays thin.",
    },
    technical: {
      insight: "Floor, pillar and dust need no light of their own: from each point, ask which piece of glass stands between it and the sun.",
      pipeline: [
        "cpu · sun on springs, clouds from slow waves, parting while held",
        "the light through the glass drawn once at four softnesses · chapel wall with mouldings, stained glass, projected colour on floor and pillar, dust beams, satin marble; then an edge filter",
      ],
      techniques: [
        "projective light",
        "Voronoi leading",
        "jittered light shafts",
        "moulding normals from distance fields",
        "filtered chequer",
      ],
      notes:
        "The glass is a function of a point on the window plane, so the projection is that function read where the ray to the sun crosses it, blurred with distance by the size of the sun. The chequer is a product of clamped triangle waves, wide by the pixel's footprint, which stays clean to the horizon. Shafts and arches get their round normals from the slope of a distance field.",
      source: "src/effects/lancet",
    },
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
      "A black and white chequer printed on glossy rubber that rolls in slow folds. Round forms swell up under it, the squares open into coloured dots, and your hand raises one of its own.",
    explanation: [
      { title: "Bend the grid", body: "Each swelling is a lens in the print. Squares near its crown grow, those round its foot crowd together, and the chequer never breaks." },
      { title: "Open the dots", body: "As the rubber stretches, a dot opens in every square, straight-sided at the foot and round at the crown, and black and white give way to two inks." },
      { title: "Light the rubber", body: "The sheet is a real height, so a softbox mirrors in the gloss, folds shade the print and one swelling throws its shadow over the next." },
    ],
    rationale: {
      idea: "A 1960s op art print that turns out to be alive.",
      firstSeconds: "Hard black and white bent by slow folds, with two big jewel-coloured spheres straining up through it.",
      interaction: "The sheet bulges to your hand, wobbles when you flick it and swells harder while you press.",
      headline: "The folds of plain chequer in the lower left; the name sits over them with a dark shadow of its own.",
      nearest: "Quasicrystal, the other tiling. That one is flat and flips; this one stretches.",
      risks: "High contrast tires the eye, so the white is a soft grey and the light falls off. Squares crowded at a rim could flicker, so every edge is filtered at the size of a pixel.",
    },
    technical: {
      insight: "A lens that slows down toward its foot bends a grid without ever tearing it, and the eye reads the crowding as a sphere.",
      pipeline: [
        "cpu · five swellings on springs, one of them under the hand",
        "single pass · folds and lens warps of the board, superellipse dots, height-field light with marched shadow, studio reflection",
      ],
      techniques: [
        "domain warping",
        "superellipse dots",
        "analytic edge filtering",
        "height field lighting",
        "spring physics",
      ],
      notes:
        "The pull toward a crown is 1 - 0.6 w (1 - r²)², which keeps the warp monotone. The folds carry the print by their slope, so squares narrow on the far side of a fold. Dot exponent goes from 7 to 2 with height. The normal comes from the height itself, and the lamp is marched nine steps across it.",
      source: "src/effects/swell",
    },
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
      "Glazed rhombs laid as a Penrose tiling that never repeats. Tiles wake in colour and churn under your hand, and a press sends a ring of flips across the floor, which settles re-laid and still a perfect tiling.",
    explanation: [
      { title: "Five sets of lines", body: "De Bruijn showed that a Penrose tiling is a grid in disguise: draw five families of evenly spaced parallel lines at 72 degrees to each other, and every crossing of two lines becomes one rhomb. Thick where the families meet at 72 degrees, thin where they meet at 144." },
      { title: "Finding the tile", body: "For each pixel the shader guesses where it lands in the grid, then tries the four nearest crossings for each of the ten pairs of families and keeps the rhomb that contains it. Forty small tests, no textures and no lookup tables." },
      { title: "Flips", body: "Sliding the five line families against each other, while keeping their offsets summing to one, keeps the tiling Penrose but turns three tiles inside a hexagon over wherever a crossing changes sides. One slide for the whole screen flips tiles along entire grid lines, far from the hand, so here the slide is a field: a lens under the hand that turns as it moves, and rings a press sends out that leave the floor slid behind them. Each tile reads the field at its grid crossing, where the three tiles of a flipping hexagon meet, so hexagons always turn over whole." },
    ],
    rationale: {
      idea: "A Penrose tiling in glazed rhombs that never repeats, and your hand slides the hidden grid behind it so tiles turn over in waves while it stays perfect.",
      firstSeconds: "A crisp, colourful ten-pointed star of tiles on the right of the screen fading into cream relief, and within a second a soft ring sets off near the star and runs across the floor, turning tiles over in gold as it passes, then again every few seconds.",
      interaction: "Under the hand a patch of tiles wakes in colour and churns, turning over as you move and settling back behind you, and a press sends a ring of flips out from that spot across the whole floor, which comes to rest re-laid. You are re-solving the tiling where you touch it, not moving a cursor over it.",
      headline: "The cream relief tiles on the left of a wide screen and at the bottom of a tall one: colour stays around the star, right and high, and the title sits over pale tone on tone tiles.",
      nearest: "Swell, also flat graphic pattern changed by the hand, but that warps a regular chequer; Kintsugi, also glaze and gold, but a real bowl. Quasicrystal is pure mathematics, an aperiodic tiling solved per pixel.",
      risks: "One shift for the whole screen flips tiles along grid lines far from the hand, which reads as random lines lighting up, so the shift is a local field and each hexagon reads it at one point. It could be heavy, so it is one pass that re-solves a tile only where the field is changing. And full colour everywhere would fight the title, so colour blooms round the star and under the hand only.",
    },
    technical: {
      insight: "A Penrose tiling is a pentagrid seen through a dual: every pixel can find its rhomb from five floor() calls and a handful of candidate crossings, so an infinite, never repeating floor costs one cheap pass.",
      pipeline: [
        "cpu · the phason field: a lens under the hand whose direction turns with the distance it travels, up to four rings sent by presses or by the idle loop, each carrying a shift that folds into the base once it has left the screen, and lagging copies of all of it",
        "fragment · pentagrid offsets from the field at the pixel, the guess (p - Σγe)/2.5, four candidate crossings per family pair, the rhomb that holds the pixel, then where the field is changing the same again with the field at that rhomb's crossing, for now, a moment ago and, where those differ, halfway",
        "fragment · glazed tiles as shallow pillows with rolled edges, each set a hair off level and mirroring a paned window, colour by rhomb type and orientation, colour bloom round the star and tile by tile under the hand, sunk joints, tiles that differ between now and a moment ago turn over from the old rhomb to the new with a warm glow, a faint sheen on each ring front, grain and vignette",
      ],
      techniques: ["de Bruijn pentagrid", "aperiodic tiling", "phason flips", "phason fields", "analytic antialiasing"],
      notes:
        "Directions e_j = (cos 2πj/5, sin 2πj/5), offsets γ_j = 0.2 + small skew + f · (cos 4πj/5, sin 4πj/5), which sum to one for any shift f. A crossing of line kr of family r and ks of family s gives the rhomb kr e_r + ks e_s + Σ ceil(x · e_j + γ_j) e_j. A brute-force check on the CPU showed the containing crossing is always within one line of the guess, so four candidates per pair suffice. A hexagon flips when three lines meet, and at that moment its three rhombs share one crossing, so reading the field at each rhomb's crossing keeps the hexagon in one piece. Lens radius 3.2 tiles (3.8 pressed), strength 0.26; rings 6.5 tiles a second carrying a shift of about 0.27; lag 0.2 s. Tall screens count tiles across, so a phone keeps about seven.",
      source: "src/effects/penrose",
    },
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
      "Earth from orbit: cloud hooks round every low, sun on the sea, a thin bright rim of air. Isobars and wind are drawn over it. Your hand is a storm that winds up while you press, until an eye opens.",
    explanation: [
      { title: "Start from pressure", body: "One field of highs and lows drives everything: the isobars are its contours, and the wind runs along them, faster where they crowd." },
      { title: "Wind up the clouds", body: "The noise that clouds are cut from is twisted round every low, tighter toward the middle, so each draws its own spiral. Cover is heavy in the lows and clear in the highs." },
      { title: "Light it from one side", body: "A low sun shades the cloud tops, throws their shadow on the sea, glitters on the water and turns the evening edge red." },
    ],
    rationale: {
      idea: "The Earth's weather as a satellite sees it and as a forecaster draws it, in one picture.",
      firstSeconds: "The curve of the planet against black, white storms turning over a deep blue ocean, fine lines and wind streaks moving across them.",
      interaction: "Your hand is a low. Isobars wrap round it, streaks speed up from white to gold to pink, and holding down winds the clouds in until the storm has an eye.",
      headline: "Open ocean under a broad high in the lower left, where the sky is clear.",
      nearest: "Perihelion, the other view from space. That is a sky of suns; this is home, with today's weather.",
      risks: "Clouds are the costly part, so they are drawn at two thirds size and lit from that texture. A chart over a photograph can get busy, so its lines are thin and fade toward the limb.",
    },
    technical: {
      insight: "A storm needs no simulation: twist the noise more the closer it is to the centre and the clouds draw the spiral themselves.",
      pipeline: [
        "once per size · Earth without weather: ocean, shelves, land, mountains, town lights, stars",
        "pass 1 · cloud deck at two thirds size, wound round every low, two half-cycles crossfaded",
        "pass 2 · cloud light and shadow, atmosphere, isobars, wind streaks, labels",
      ],
      techniques: [
        "sphere tracing in closed form",
        "domain twist",
        "flow map advection",
        "analytic contours",
        "atmospheric limb",
      ],
      notes:
        "Chart points lie on the globe by an equal-distance mapping that both the shader and the pointer invert exactly. Isobar distance is the fraction to the nearest contour over the gradient's length, so lines stay one pixel wide. Streaks are dots in a jittered grid read back along the local wind, in three staggered sets. Cloud tops are lit from the slope of their thickness and shaded by four taps toward the sun.",
      source: "src/effects/isobar",
    },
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
      "A mechanical flip dot board seen up close, thousands of discs turning on their pins. A coral and ivory tide drifts across, and every wave clears a path of words. Your hand turns discs; a press sends a wave.",
    explanation: [
      { title: "Remember every disc", body: "The board keeps one value per disc: how far it has turned and what it carries. Each frame they turn a little toward where they should be." },
      { title: "Flood it with tide", body: "A slow noise drifts over the board as a halftone, sparse ivory at its edge and solid coral at its heart." },
      { title: "Let waves write", body: "Behind each wave the discs clear and spell a line of text in amber, and a moment later the tide closes over it." },
    ],
    rationale: {
      idea: "An old station departure board that has learned about the sea.",
      firstSeconds: "A black panel of real discs under a lamp, tides of coral and ivory rolling through with that ripple of turning edges, and words surfacing in it.",
      interaction: "Discs flip under your hand the instant you touch them. Press and a wave runs out and leaves its sentence behind it.",
      headline: "The black discs in the lower left, where the tide thins out.",
      nearest: "Truchet, also a grid that answers in waves. That is a diagram; this is a machine you could hear.",
      risks: "Thousands of discs could be slow, so each pixel tests only the nine nearest. Small type could be illegible, so letters are seven discs tall and lines stand well apart.",
    },
    technical: {
      insight: "A disc halfway through its turn is what sells the board: thin, bright along one edge, and shading the one behind it.",
      pipeline: [
        "pass 1 · board state, one texel per disc: turn and colour, tide halftone, waves of text",
        "pass 2 · perspective ray against the nine nearest discs, lamp shadow against the same nine, panel wells",
        "last · edge filter",
      ],
      techniques: [
        "ping-pong state",
        "ray and disc intersection",
        "ordered dither halftone",
        "bitmap type",
        "local shadow test",
      ],
      notes:
        "Discs turn on a diagonal pin and are cut by the ray in painter's order, so overlaps are right at any angle. The halftone threshold is an 8 by 8 Bayer matrix against domain-warped noise. The sentence is set in a 5 by 7 face stored as bit masks and offset along the board per row.",
      source: "src/effects/glyph",
    },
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
      "Ten sheets of coloured card, cut along the contours of a slowly shifting landscape and stacked with air between them. Lean to look into the layers; press and a new hill pushes up through the sheets.",
    explanation: [
      { title: "Cut the contours", body: "A soft landscape is sliced at ten heights, and each slice is one sheet, deep navy at the bottom and cream on the peaks." },
      { title: "Leave air between", body: "Every sheet stands clear of the next, so a single step throws a crisp thin shadow and a cliff of many sheets a deep, soft one." },
      { title: "Light the card", body: "One lamp from the side finds the tooth of the card, the sag between supports and the white core along each cut edge." },
    ],
    rationale: {
      idea: "A paper relief map deep enough to lean into.",
      firstSeconds: "Bands of navy, teal, sand and coral folding round each other, with real depth in every edge.",
      interaction: "Move and the sheets slide over each other as if you had moved your head. Press and a hill climbs out through them, sheet by sheet.",
      headline: "The deep navy valley in the lower left.",
      nearest: "Découpé, also cut paper. That is loose shapes you arrange; this is one landscape you look down into.",
      risks: "Without depth it is only a contour map, so shadows are cast by height, not drawn as outlines. It is one pass with a handful of landscape reads.",
    },
    technical: {
      insight: "A shadow that knows how many sheets it falls is what turns a contour plot into a paper relief.",
      pipeline: [
        "cpu · viewpoint and hill on springs, light direction",
        "single pass · landscape and slope, top sheet by walking down the stack, five height-offset shadow reads, card surface and cut edge",
      ],
      techniques: [
        "level set layering",
        "parallax by slope",
        "height-scaled shadows",
        "raking light",
        "domain-warped noise",
      ],
      notes:
        "The sheet over a pixel is found from one landscape sample and its slope, shifted by sheet number times tilt. Each of the five sheets above is then read at its own distance toward the lamp and softened with height. Card tooth fades out below a pixel.",
      source: "src/effects/papercut",
    },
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
      "A spun aluminium instrument with soft pads lit from inside. The knob sweeps round, and every lit pad it reaches is pushed down, flares and sings. Tap or drag to write the tune; left alone it rewrites itself.",
    explanation: [
      { title: "Lay out the score", body: "Sixteen steps go round and eight notes run from the inside out. A lit pad is a note." },
      { title: "Turn the knob", body: "The mark on the knob is the playhead. Each lit pad it passes sinks, flares and throws its colour on the metal." },
      { title: "Keep it in tune", body: "The notes are a pentatonic scale, so whatever you draw sounds right. Sound starts with your first press." },
    ],
    rationale: {
      idea: "A beautiful round music machine that plays whatever you light up.",
      firstSeconds: "Brushed metal at dusk with soft pads glowing blue to amber, a knob turning, light chasing round the rim.",
      interaction: "You write music by touch and hear it on the next turn. The tune stays yours until you change it.",
      headline: "The dark table in the lower left, off the edge of the instrument.",
      nearest: "Side A, the other thing that turns and plays. That plays one record; this plays you.",
      risks: "Sequencers can look like tools, so there are no labels and no grid lines. Sound stays off until you press, and can be muted.",
    },
    technical: {
      insight: "On a round score there is no beginning, so anything you draw is already a loop.",
      pipeline: [
        "cpu · 128 cells, playhead, pad pressure springs, idle rewriting, synthesised plucks with echo",
        "single pass · anisotropic spun metal, translucent pads lit from beneath, light spill, knob and rim lamps",
      ],
      techniques: [
        "polar layout",
        "anisotropic highlights",
        "subsurface glow",
        "light spill",
        "Web Audio synthesis",
      ],
      notes:
        "The metal's grain runs round the centre, so its highlight stands as a bright wedge that stays put while the parts turn. A pad's glow is its own colour through a soft dome, plus what its lit neighbours spill on it. Spill on the metal is summed only from cells near the pixel.",
      source: "src/effects/rondo",
    },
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
      "A nebula with a burning sun, a ringed giant and a small blue world, and comets falling round them. Press, pull back like a slingshot and see where it will go. Let go and it draws its orbit in light.",
    explanation: [
      { title: "Let gravity do it", body: "Comets fall under plain inverse-square gravity from three masses, stepped many times a frame." },
      { title: "Leave the shutter open", body: "Each stretch of flight is laid on a plate that fades slowly, so orbits build up like a long exposure." },
      { title: "Paint the sky once", body: "The nebula, its dust and its stars are drawn once per window size, then only looked up." },
    ],
    rationale: {
      idea: "A slingshot for comets, in a sky worth throwing them across.",
      firstSeconds: "A bright sun boiling in rose and amber gas, blue dust to the left, fine curved trails crossing the dark.",
      interaction: "You pull back, see the orbit you are about to make, and let go. A good throw loops the sun; a bad one ends in it.",
      headline: "The blue-black dust in the lower left, away from the sun.",
      nearest: "Isobar, also seen from space, looks down at one planet. This looks out.",
      risks: "Orbits can fly off and leave an empty screen, so new comets keep arriving by themselves. The nebula would be too slow to redraw, so it is not.",
    },
    technical: {
      insight: "Showing the path before the throw turns a physics toy into a game: now you can aim.",
      pipeline: [
        "once per size · nebula, dust and stars",
        "pass 1 · exposure plate, one segment of light per comet per frame",
        "pass 2 · sky, sun, planets, trails, comets with tails away from the sun, aiming path",
      ],
      techniques: [
        "inverse-square gravity",
        "Verlet substeps",
        "long exposure accumulation",
        "baked nebula",
        "predicted trajectories",
      ],
      notes:
        "The predicted path runs the same integrator as the flight, so the dots are where the comet will go. Trail segments are cut flat at both ends, so joins do not bead. Tails point away from the sun and lengthen as the comet falls in.",
      source: "src/effects/perihelion",
    },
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
      "An endless run of painted plaster walls standing in a shallow pool, each with a doorway to the next: round, six-sided, square. Hold to fly faster through them; the pointer steers round the bends.",
    explanation: [
      { title: "Line up the walls", body: "Every wall has an opening, and the shape changes a little from one to the next, circle to hexagon to square to triangle." },
      { title: "Stand them in water", body: "The path ahead is followed down to the pool, bounced and followed on, so each doorway hangs upside down under itself." },
      { title: "Aim the sun", body: "Sunlight comes over your shoulder and only reaches a wall through the doors before it, which cuts a crescent on each." },
    ],
    rationale: {
      idea: "Walking through an endless painted building, always about to see the next room.",
      firstSeconds: "Warm walls in coral, ochre and blue, a small bright way out far ahead, and its reflection leading you to it.",
      interaction: "Hold and you surge forward; let go and you drift. You look round a corner by moving your hand.",
      headline: "The near wall and water in the lower left, broad and calm.",
      nearest: "Wind Tunnel, also a rush forward, is all speed and no place. Here every frame could be a photograph.",
      risks: "Fast corridors make people queasy, so banking is gentle and speed comes only while you hold. It is one walk through at most 28 walls.",
    },
    technical: {
      insight: "Light that has to come through the same doors as you do shows the depth better than any fog.",
      pipeline: [
        "cpu · travel, speed, steering and bank on springs, wall offsets along a winding path",
        "single pass · walk the walls near to far, one bounce off the pool, sun tested back through the openings, plaster and paint; then an edge filter",
      ],
      techniques: [
        "layered plane walk",
        "polygon distance fields",
        "planar reflection",
        "sun through portals",
        "spring camera",
      ],
      notes:
        "A wall is two parallel planes joined by its reveal, all from one distance field that blends neighbouring polygons. The sun test steps back through up to four openings along the light. Ripples on the pool tilt the bounced ray, more in the distance.",
      source: "src/effects/vanish",
    },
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
      "A glass vase turning on a lathe, white and gold canes crossing in its wall and a bead of air in every mesh. Press and drag down its side and the torch reshapes it: your line becomes its silhouette, glowing where you worked it.",
    explanation: [
      { title: "Turn a line into a body", body: "The vessel is 32 radii up its height. Your pointer sets the radius at its own height, and the lathe spins that into a form." },
      { title: "Follow the light through", body: "Every look passes through the wall up to four times, picking up tint, crossed canes, small bubbles and a reflection of the window and lamps each time." },
      { title: "Keep it hot", body: "Glass you have just worked glows orange and cools over a few seconds." },
    ],
    rationale: {
      idea: "Glassblowing you can do with one finger.",
      firstSeconds: "A striped glass vessel turning slowly in teal light, bright edges, gold threads crossing behind white ones.",
      interaction: "Draw a waist, a lip or a belly and the glass follows at once, glowing under the flame. The shape you leave is the shape it keeps.",
      headline: "The dark sweep in the lower left, clear of the chuck.",
      nearest: "Kintsugi, the other vessel, is mended by itself. This one is made by you.",
      risks: "Glass drawn in outline looks like a wireframe, so every wall refracts, tints and mirrors hard-edged lamps. The ray crosses it at most four times.",
    },
    technical: {
      insight: "A solid of revolution needs only its outline, and an outline is something anyone can draw.",
      pipeline: [
        "cpu · 32 radii on springs, heat that cools, torch under the pointer, idle vessels",
        "single pass · orthographic ray through the open surface of revolution, up to four crossings with crossed canes, bubbles, tint and studio reflection, a rolled lip, ceramic foot plate, chuck, torch; then an edge filter",
      ],
      techniques: [
        "surface of revolution",
        "ray marched crossings",
        "fresnel and tint",
        "black body glow",
        "spring profile",
      ],
      notes:
        "The view is orthographic, so the silhouette on screen is exactly the profile drawn. Crossings are found by stepping the radius against the profile and halving. Canes are lines in the unrolled wall, twisted by height, white one way and gold the other, the old Venetian reticello, with a bubble caught in each mesh.",
      source: "src/effects/lathe",
    },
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
      "Weeds, oak leaves, flowers and suns cut from gouache-painted paper, laid over big sheets of colour. Lift a piece and its shadow grows; put it down where you like. Tap an empty spot to cut a new one.",
    explanation: [
      { title: "Paint, then cut", body: "Each sheet has its own brush direction, thin where paper shows through and ridged where the paint was thick. Scissors never run quite true." },
      { title: "Lay the ground", body: "Big plain sheets in sky, ochre, lilac and red make a patchwork, and each new cut-out picks a colour that stands out on what lies under it." },
      { title: "Lift a piece", body: "It rises to the top, its shadow slides away and softens, it swings as you carry it and settles where you let go." },
    ],
    rationale: {
      idea: "A wall of painted paper cut-outs that is never finished, because you can always move one.",
      firstSeconds: "Full colour at once: white fronds on vermilion, yellow on lilac, ultramarine on sky, and an unseen hand trying a leaf somewhere else.",
      interaction: "You arrange real things. Each piece lifts, swings and drops, and the composition you leave stays.",
      headline: "The bare cream sheet in the lower left, with a few pencil lines on it.",
      nearest: "Papercut, also paper, is one landscape you look into. This is loose pieces you compose.",
      risks: "It could turn to clutter, so new pieces look for room and colours that would vanish are skipped. Pieces out of reach of a pixel are skipped too.",
    },
    technical: {
      insight: "Paper reads as paper from its edge: a white core, a slight curl, and a shadow that is never the same width twice.",
      pipeline: [
        "cpu · up to 20 pieces with turn, lift and swing on springs, stacking order, hit tests on the same outlines, an idle hand",
        "single pass · cream wall sheet, eight ground sheets, then each piece in order with two-part shadow, brush relief and lit cut edge",
      ],
      techniques: [
        "signed distance fields",
        "smooth union of limbs",
        "brush relief",
        "uneven contact shadows",
        "spring physics",
      ],
      notes:
        "A weed is a stem with fingers folded about it, read only for the three nearest and joined with a small smooth union; a flower is a polar outline with uneven lobes. The hit test runs the same formulas on the CPU. Shadow width follows a slow noise, so edges seem to lift by different amounts.",
      source: "src/effects/decoupe",
    },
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
      "Square maple blocks inlaid with circles, arches and bars in red, blue, yellow and black, lit through a tall window. Tap a block and it lifts out, turns a quarter and drops home; drag to turn a whole row.",
    explanation: [
      { title: "Inlay the blocks", body: "Every block holds one figure let into the wood as its own piece, painted thin enough for the grain to show, or left bare." },
      { title: "Lift before you turn", body: "A square cannot turn inside a tight floor, so a block first rises clear of its neighbours. Its sides show and its shadow falls over them." },
      { title: "Let the sun in", body: "Light from a tall window lies across the floor in panes, with leaves moving outside." },
    ],
    rationale: {
      idea: "A modernist toy floor you can rewrite one quarter turn at a time.",
      firstSeconds: "Bold figures in warm sun, long window shadows across them, and every few seconds a ripple of blocks popping up, turning and dropping.",
      interaction: "Each tap is one definite move with weight in it: up, round, down, a small bounce. Drag and you turn a stroke of them.",
      headline: "The blocks left as bare maple in the lower left, their figures inlaid wood on wood.",
      nearest: "Quasicrystal also turns tiles, as a field of light. These are single wooden blocks, moved by hand.",
      risks: "Colour everywhere would shout, so nearly half the blocks are bare and the palette is four paints. Each pixel tests nine blocks at most.",
    },
    technical: {
      insight: "Lifting the block solves the geometry and makes the moment: only a raised block can turn, and only a raised block throws a shadow.",
      pipeline: [
        "cpu · turn and height of 308 blocks on springs, taps, drags along the pointer's path, idle waves",
        "single pass · ray against the nine nearest blocks, soft shadows from raised ones, inlay joints, worn edges, wood and satin lacquer, window light; then an edge filter",
      ],
      techniques: [
        "ray and box intersection",
        "distance field inlays",
        "soft box shadows",
        "procedural wood grain",
        "spring physics",
      ],
      notes:
        "A block may only turn once it stands clear, so the turning spring is gated by height. Shadows read each raised neighbour's rotated square at three heights and soften with distance. Figure joints and grain fade as they approach a pixel, so the far rows stay calm.",
      source: "src/effects/quarter",
    },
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
      "Lacquered spheres on steel arms wind up a mast strung with brass beads, in a coral photo studio. The turns open to your hand. Flick it to spin: it keeps your momentum, flares out like a skirt and slowly winds down.",
    explanation: [
      { title: "Momentum", body: "The sculpture has one angular speed. A drag takes hold of it and turns it with the hand; let go and it keeps the speed of the flick, losing it slowly to friction, while a soft motor keeps it turning when nobody is near." },
      { title: "Flare and lag", body: "The faster it spins the further the spheres swing out, the top ones most, like a dancer's skirt. The turns level with your hand open a little before you even touch them. A sudden change of speed makes the top of the spiral lag and catch up on a spring, and the column leans a little the way it was flicked." },
      { title: "A studio shot", body: "Each pixel casts one ray and tests every sphere exactly. Lacquer and brass are true mirrors under their colour: a second ray leaves the surface and finds the neighbours, the plinth, the coral sweep and the softboxes standing round the set. The floor and the spheres take a soft shadow from every sphere." },
    ],
    rationale: {
      idea: "A kinetic sculpture in a photo studio that you spin with a flick, and it flares out with the speed you give it.",
      firstSeconds: "A bright coral studio sweep with a tall spiral of glossy white, pink, blue and lime spheres on steel arms turning slowly on a pale plinth, brass beads up the middle, a soft shadow behind, and every so often it gives itself a push and fans out.",
      interaction: "Momentum and gesture speed: how hard you flick decides how fast it turns and how wide it flares, and the spin carries on after you let go, so the result is in the gesture, not in where the pointer is.",
      headline: "The sculpture stands right of centre on a wide screen and high on a tall one, so the lower left is plain coral sweep.",
      nearest: "Cradle is also glossy balls, but in a dark desk scene you grab one at a time. Mobile turns in moving air. Whirl is a bright studio shot driven by the speed of your flick.",
      risks: "Too heavy, so spheres are hit analytically, the floor shadow work is skipped away from the sculpture, and each pixel casts one ray and one bounce. Nausea at speed, so the spin is capped and flare and lean are eased on springs.",
    },
    technical: {
      insight: "Forty-eight exact spheres are cheaper to ray trace than one marched shape, cheap enough that every one can mirror all the others.",
      pipeline: [
        "cpu · angular speed with friction, a motor and idle pushes, the hand's flick as spin, flare from speed, top lag and lean on springs from acceleration, and the centres of 32 spheres on the spiral and 16 beads on the mast",
        "fragment · a seamless coloured sweep, one ray tested against every sphere and the plinth, soft penumbra shadows and occlusion, lacquer with depth under a clear coat, brass, one mirror bounce into the set and its lamps, steel arms laid over by pixel coverage; then an edge filter",
      ],
      techniques: ["analytic ray tracing", "soft shadows", "ambient occlusion", "ray traced reflection", "angular momentum"],
      notes:
        "Spheres shrink from 0.116 to 0.056 up the mast and sit about 0.6 radians apart, flaring by up to 0.48 at the top at full speed. The arms are thinner than a pixel can trace, so each is measured against the ray and blended by coverage. Spin is capped at 16 radians per second and friction has a three second time constant. The penumbra widens with distance from each sphere.",
      source: "src/effects/whirl",
    },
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
      "A quiet room in the afternoon. Sun comes through a wooden venetian blind, lies in stripes across an oak desk and the floor and stands in the dusty air. Drag up or down to tilt the slats.",
    explanation: [
      { title: "One window", body: "All the sunlight in the room is one question: does a straight line from this point to the sun get through the window and past the slats? The desk, the floor, the beams in the air and every mote of dust ask it the same way, so the stripes, the shafts and the glints always agree." },
      { title: "The blind", body: "Each of the 17 slats has its own angle. Your drag turns the top one, and each slat below follows the one above on its ladder tape, so a turn runs down the blind. A draft from the window rocks the lower slats, and the stripes on the floor breathe with them." },
      { title: "A photograph", body: "Oak, plaster, cloth, glaze and brass are baked once from noise at start-up. The room is lit by one sun, a little skylight and the warm bounce off the sunlit boards, all in linear light, then tone-mapped once like film and dithered." },
    ],
    rationale: {
      idea: "A real room in the afternoon where you turn the blind and watch the sun change everywhere at once.",
      firstSeconds: "A dim, warm plaster room, a bright window behind a wooden blind, sun stripes on an oak desk with a vase of olive branches, and a striped patch of light on the floor with leaf shadows in it, while the slats drift and dust turns in the beams.",
      interaction: "Turning the slats is the light switch of the whole scene: the stripes widen, narrow and close on the desk and the floor, the beams fade, and the room dims or fills with warm bounce, so one small gesture changes everything you see.",
      headline: "The window and desk sit centre right and the sun falls right of centre, so the lower left is dim floorboards in shade.",
      nearest: "Lancet also throws window light on a floor, but through coloured glass with the pointer as the sun. Siesta is the first three.js scene: a furnished, photographic room where you operate the blind itself.",
      risks: "Too heavy, so the scene is drawn at no more than about 2 megapixels, the shadows of the desk things are rendered once, the slats are a formula instead of a shadow map, and the beams run at half resolution. Fog, so the beams are compressed before they are added and thin out near the floor and the window.",
    },
    technical: {
      insight: "Shadows of a blind need no shadow map: the slats are a known row of boards, so whether the sun gets through is a little formula of the point and the slat angles.",
      pipeline: [
        "start · oak, plaster, cloth and brass baked from periodic noise into mipmapped textures; a dark studio of window and floor cards prefiltered for reflections; the shadow map of the desk, vase, branches and books rendered once",
        "cpu · drag to tilt, each slat following the one above, a draft on the lower slats, idle drift, how open the blind is, the camera's slow look round",
        "three.js · the room in a half-float MSAA target: physical materials whose sun is multiplied by the window and slat formula, a skylight area light, warm bounce, dust motes lit by the same formula",
        "post · beams marched at half resolution through the room's air up to the first surface, a small bloom, ACES tone mapping, sRGB and dither; then copied to the stage's WebGPU canvas",
      ],
      techniques: ["three.js", "analytic shadows", "volumetric light", "PBR materials", "tone mapping"],
      notes:
        "The sun's penumbra widens by its angular size times the distance to the slat that casts it. In the air the slat shadows are box-filtered five times wider, or sheets of light seen edge-on alias into moire. The beams are compressed before they are added so they never lift the black point.",
      source: "src/effects/siesta",
    },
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
      "Sunlit shallows over a coral reef. Fourteen hundred silver sardines mill round in a bait ball under a rippling surface, and shafts of light stand in the water. Hold to feed them, sweep through to startle them.",
    explanation: [
      { title: "The school", body: "Every fish follows a few local rules: keep a little room, swim the way the neighbours swim, circle the school's centre at its own radius and depth, go for food it can see, keep clear of your hand. Fourteen hundred of them doing that make the slow tornado of a bait ball. A fright jumps from fish to fish, so it runs through the school as a wave." },
      { title: "The light", body: "One sun comes down through a moving surface. The same caustic function brightens the sand, the rocks, the corals, the sea fans and the fish, and a shaft pattern of the same surface is marched through the water, so the bright webs on the sand sit under the beams that make them. Look up and the surface is Snell's window: sky through the waves, and beyond it the mirror of total internal reflection." },
      { title: "The water", body: "Every pixel's distance comes from the depth buffer and the water is applied once: red is absorbed first, then green, and blue light is scattered in from the direction you look, so the fish, rocks and surface all fade into one sea. Silver flanks reflect a prefiltered sea with a bright window overhead, so a fish that rolls toward the light flashes." },
    ],
    rationale: {
      idea: "Diving into sunlit shallows where a huge school of silver fish wheels around you and reacts to your hand.",
      firstSeconds: "Rays of sun slant down through teal water onto rippled sand netted with moving caustics, while a ball of hundreds of silver fish turns slowly overhead, flanks flashing, under the bright, rippling surface.",
      interaction: "It is what anyone does at an aquarium: hold to sprinkle food and the hungry fish break from the ball to chase the flakes; sweep fast through the school and a fright runs through it in a flashing wave before it closes up again.",
      headline: "The school mills right of centre and up toward the surface, so the lower left is dim sand and a rock in shade under the title.",
      nearest: "Koi also has fish, seen from above in a pond as painted shapes. Shoal is a full three.js underwater scene from inside the water: a 700 fish school with caustics, light shafts, absorption and Snell's window.",
      risks: "Too heavy, so the fish are one instanced mesh driven by a grid-based flock on the CPU, the scene is drawn at about 1.9 megapixels and the beams at half resolution. Murk, so the beams are compressed before they are added and the water darkens to deep blue with distance.",
    },
    technical: {
      insight: "Underwater is mostly one function: light lost and gained along each view ray. Apply it once from the depth buffer and everything sits in the same sea.",
      pipeline: [
        "start · dunes, rocks and sea grass built from noise; a sea environment prefiltered for the silver reflections",
        "cpu · 720 fish on a uniform grid: separation, alignment, a milling ring per fish, food, the hand, fear passed between neighbours; matrices and tail phase into one instanced mesh",
        "three.js · physical materials whose sun is multiplied by an analytic caustic net, a shadow map of the school on the sand, the surface as Snell's window, marine snow, food flakes, into a half-float MSAA target",
        "post · light shafts marched at half resolution, absorption and in-scatter from depth, a small bloom, ACES tone mapping, sRGB and dither",
      ],
      techniques: ["three.js", "flocking", "caustics", "volumetric light", "instancing", "tone mapping"],
      notes:
        "Each fish banks into its turns, and a frightened fish rolls back and forth, so silver flashes come from the flock itself rather than from a sparkle effect. Caustic nets fade to their mean below their pixel footprint so the far sand does not shimmer.",
      source: "src/effects/shoal",
    },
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
      "Sixteen hundred lacquered dominoes stand in one long spiral on polished concrete. As the chain falls their painted backs open into a pinwheel across the floor. Tap a domino to knock it over, drag to stand them up again.",
    explanation: [
      { title: "One rule", body: "Each domino is a board that pivots on its front bottom edge and swings down under gravity. It may never pass the angle at which its top rests on the back of the next board. Applied from the far end back every step, that rule makes the knock, the travelling wave and the long stack of leaning boards behind it." },
      { title: "The picture", body: "Every board's back is painted with its own piece of a five blade pinwheel. Standing, you see their ivory edges; lying down, their backs face up, so the picture opens out behind the wave and twists round the spiral as it goes." },
      { title: "The studio", body: "One low key light rakes across the floor for long shadows, a prefiltered studio of softbox cards gives the lacquer its highlights, and a shallow depth of field from the depth buffer makes it read like a macro photograph. Everything is lit in linear light and tone-mapped once." },
    ],
    rationale: {
      idea: "The satisfaction of a domino run, at a scale you never get to build yourself, with a picture hidden in it.",
      firstSeconds: "A huge spiral of ivory dominoes on dark polished concrete with long raking shadows, and the first board already tipping at the centre, so a wave starts running round and colour blooms behind it.",
      interaction: "Knocking a domino is the most obvious thing in the world to do, and the result is out of all proportion: one tap anywhere starts a wave that runs for half a minute and paints the floor. Boards rock as your hand passes over them, and dragging stands fallen ones back up so you can set up your own run.",
      headline: "The spiral sits right of centre and the camera looks across it, so the lower left is bare concrete in soft focus under the title.",
      nearest: "Quarter Turn has domino-like waves of turning tiles on a flat poster, and Cradle is a ray-traced desk toy. Topple is a three.js chain of 1600 real boards with leaning physics and a picture that only appears as they fall.",
      risks: "Too heavy, so the boards are one instanced rounded box, the physics is one pass of angle limits along the chain, and the scene is drawn at about 2 megapixels. A one-off gimmick, so the run resets itself from the far end and the tap and drag let you start waves anywhere.",
    },
    technical: {
      insight: "A domino run needs no collision detection: in a chain, the only contact is each board's top on the next board's back, so it is one angle limit per board.",
      pipeline: [
        "start · a 1600 board Archimedean spiral, each board's back colour from a pinwheel at its position; a studio of softbox cards prefiltered for reflections",
        "cpu · per board: swing under gravity, then from the far end back clamp each angle to where it rests on the next, hand on the swing at a knock; righting under the hand; the idle run and reset",
        "three.js · one instanced rounded box with clearcoat lacquer and the painted back revealed as it lies down, a polished concrete floor with saw cuts that mirrors every board, a 2048 shadow map from a low key light, into a half-float MSAA target",
        "post · depth of field gathered from the depth buffer, a small bloom, ACES tone mapping, sRGB and dither",
      ],
      techniques: ["three.js", "instancing", "constraint physics", "depth of field", "PBR materials", "tone mapping"],
      notes:
        "The limit for board i is the next board's angle plus asin(gap times cos(next) over height). Clamping from the far end backwards lets one pass carry a push down the whole stack, so a board you stand up lifts the one leaning on it to exactly the right angle.",
      source: "src/effects/topple",
    },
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
      "An old cherry tree in full bloom against a pale spring sky, the sun low behind it so the blossom glows. Petals drift off on the breeze. Swipe across the tree to blow a gust and a storm of petals tears loose; tap for a puff.",
    explanation: [
      { title: "The tree", body: "Grown from one seed: a short trunk splits into wide limbs that divide again and again, reaching out from the crown and drooping at the tips. The trunk flares into roots that run into the ground and every limb peels off the one before it. Blossom grows the way it does on a real cherry: in bunches on spurs along the twigs, about thirty thousand bunches of seven flowers. How much light reaches each bunch is counted through the others, so every spray has a sunny top and a shaded underside." },
      { title: "The wind", body: "One bend function moves the bark, the flowers and the point where each petal lets go, so everything hanging on a branch moves with it. Your swipe adds a gust in its direction; petals near your hand tear off and ride in its wake, and the loose ones fall slowly, flutter and tumble on the moving air." },
      { title: "The light", body: "The sun sits low behind the tree. Petals are lit like thin paper: light comes through them, strongest when you look toward the sun, so the crown glows against the sky. Depth of field from the depth buffer softens the hills and the petals that pass close, and everything is tone-mapped once." },
    ],
    rationale: {
      idea: "Standing under a cherry tree in full bloom on a spring afternoon, and making the wind blow through it.",
      firstSeconds: "A huge crown of pink and white blossom glowing against a pale blue sky with the sun behind it, a dark gnarled trunk, hazy hills and a meadow, and petals already drifting down across the view.",
      interaction: "Everyone has wished they could shake a blossom tree: a swipe is a gust that bends the branches the way you swiped and tears loose a storm of petals that follows your hand, so the scene answers the gesture with something beautiful.",
      headline: "The trunk stands right of centre and the crown fills the top, so the lower left is soft sky over hazy hills and meadow under the title.",
      nearest: "Meadow lets you run a hand through golden grass in a single shader. Hanami is a three.js tree with real branches, two hundred thousand flowers lit from behind, and petals you tear loose with a gust.",
      risks: "Too heavy, so the flowers are one instanced low-poly mesh, the petals in the air a ring of 2600 instances, the shadow map is drawn once and the scene is drawn at about 2 megapixels. Too sweet, so the bark is dark and gnarled and the light comes from behind.",
    },
    technical: {
      insight: "If bark, blossom and the petals' starting points share one bend function of position, the whole tree moves as one thing without any skeleton.",
      pipeline: [
        "start · a recursive cherry grown from a seed: a flared, rooted trunk and tapered Bezier tubes for the bark that leave along their parent, spurs with bunches of seven flowers, the light through the crown counted in a coarse grid, one painted 512 px flower texture",
        "cpu · breeze plus your gust, petals shed from the swayed flower positions, flight toward the moving air with a slow fall and flutter, the hand's wake, a puff on tap",
        "three.js · a sky with the low sun, a snowy range and woods in flower; a meadow of 84000 blades with fallen petals running into the mist; bark and instanced flowers bent by the same function in their vertex shaders; petals lit by light coming through them",
        "post · depth of field gathered from the depth buffer, a small bloom on the sun, ACES tone mapping, sRGB and dither",
      ],
      techniques: ["three.js", "procedural tree", "instancing", "translucency", "depth of field", "tone mapping"],
      notes:
        "Each flower's whole instance is bent by the sway at its own origin, so petals never shear off their flower; the bark bends per vertex with the same function, and the tips, far from the trunk, move most.",
      source: "src/effects/hanami",
    },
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
      "A snow globe on a walnut desk by a window on a snowy evening, a little village inside with its windows lit. Press to pick it up and shake it: the snow whirls round the glass, then drifts slowly back onto the roofs.",
    explanation: [
      { title: "The globe", body: "A turned walnut base with a brass collar holds a sphere of glass full of water. Inside, a church, five houses with lit windows and a ring of firs sit on a mound of snow. The glass is drawn by three.js transmission: the scene is drawn once into a texture and the sphere bends it, so the village is magnified and the window behind is warped toward the rim, like looking through a real globe." },
      { title: "The water", body: "Shaking does not push the snow, it pushes the glass. Each change in the globe's velocity goes into the water as a slosh, a slow swirl that lingers after you stop, and a burst of eddies. About four thousand flakes and some silver glitter follow the water while they sink, slide down the glass, and come to rest on the mound and the roofs until the water moving past them is quick enough to lift them again." },
      { title: "The room", body: "The desk is varnished walnut boards pushed against a deep window set into a plastered wall, with frost on the panes, pleated linen curtains, three gilt books, a mug and a candle in a brass holder, and the varnish mirrors the lit street outside. A desk lamp rakes in from the left and casts the globe's shadow; when you lift it the shadow and the dark contact pool under the base spread and fade. Outside, snow falls past lit windows across the street, softened by depth of field, and everything is tone-mapped once at the end." },
    ],
    rationale: {
      idea: "Picking up a snow globe and shaking it, with the snow behaving the way it does in water.",
      firstSeconds: "A glass globe on a walnut desk lifts itself for a quick shake, and the snow that lay on a little lit-up village whirls up and drifts back down, and a blurred winter street of warm windows and falling snow through the window behind.",
      interaction: "Everyone knows what to do with a snow globe: press lifts it off the desk with its shadow falling away, and how hard you shake decides how wild the snowstorm is; then you watch it settle, which is the part people actually love.",
      headline: "The globe stands right of centre and high on phones, so the lower left is dark, quiet desk under the title.",
      nearest: "First Snow lets you write in snow lying on a bench; Snow Globe is a three.js glass object you pick up and shake, with snow simulated in water and a village seen through refracting glass.",
      risks: "Too heavy, so it has one shadow map, one transmission pass, flakes as two instanced meshes and the scene drawn at about 2 megapixels. Looking like a toy render, so the glass refracts and reflects a real room, the base is lacquered walnut with brass, and the snow settles on roofs.",
    },
    technical: {
      insight: "Shake the container, not the snow: feeding the change in the globe's velocity into the water gives every gesture the right storm for free.",
      pipeline: [
        "start · a turned walnut base and brass collar, a snowy mound, church, houses with lit windows and ragged firs, a reflection environment of a dark room with the window and the lamp",
        "cpu · the globe on a spring to your hand while pressed, tilting with its motion; its change in velocity in its own frame feeds a slosh, a decaying swirl and eddies; flakes follow the water, sink, slide on the glass and rest on the mound and roofs",
        "three.js · a lamp with one shadow map, a transmissive glass sphere that refracts the opaque scene, instanced flakes and glitter, a winter street outside the window",
        "post · depth of field with an in-focus band round the globe, bloom, ACES tone mapping, sRGB and dither",
      ],
      techniques: ["three.js", "transmission", "particles", "shadow map", "depth of field", "tone mapping"],
      notes:
        "Each flake reads the eddies at its own offset: settling particles in a steady cellular flow gather into falling columns, which in a globe looks wrong.",
      source: "src/effects/globe",
    },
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
      "A stunt kite over a sunny beach, its ribbon tails streaming behind it. Left alone it loops round a figure of eight. Press to take the lines: drag left or right to turn, hold for power, tap for a tug.",
    explanation: [
      { title: "The kite", body: "A swept delta of ripstop nylon in coral, saffron and navy chevrons on carbon spars. It always flies forward; pulling one line more than the other turns it. In the middle of the wind window, low and straight downwind, it is fast and strong; at the edges and overhead it slows to a hover. Let go and it turns up and parks at the top, the way a real one does." },
      { title: "The tails", body: "Three ribbons hang from the trailing edge. Each is a chain of points pulled toward the moving air, so they stream out behind the kite and draw its loops and dives across the sky, twisting and fluttering as they go." },
      { title: "The beach", body: "An afternoon sun high over the sea, cumulus piling up over the horizon. The clouds are marched once into a panorama when the page opens and only looked up after that. The sea is shaded per pixel: a long swell and chop that fade out with distance, the sky reflected more at grazing angles, glitter under the sun, teal shallows and lines of surf running up a wet band of sand. Dry sand carries wind ripples and a wrack line; marram grass bends on the dunes and an old groyne of posts and rails runs out into the water." },
    ],
    rationale: {
      idea: "Standing on a windy beach flying a stunt kite, and actually holding the lines.",
      firstSeconds: "A bright kite loops round a figure of eight over a glittering sea, three long ribbon tails drawing curves across a deep blue sky, with surf, dunes and marram grass below.",
      interaction: "The hand gets the lines, not a cursor: drag sideways and the kite turns that way, loops if you keep pulling, dives when you aim it down, and climbs to a hover when you let go, so there is real skill to it and a reason to come back.",
      headline: "The sea and the flat wet sand along the bottom left stay calm under the title; the dunes and grass are on the right.",
      nearest: "Lantern Night lets you release sky lanterns over a lake at night; Sea Breeze is a bright daytime beach where you fly one kite yourself, with its own flight model and tails that write its path.",
      risks: "Too heavy, so the sea is one analytic shader with no reflections pass, the shadow map is drawn once, and the scene is drawn at about 2 megapixels. Losing the kite, so the camera follows it and keeps it inside the frame wherever it flies.",
    },
    technical: {
      insight: "A dual-line kite is just a point on a sphere round your hands with a heading: speed comes from where it is in the wind window, and steering only turns the heading.",
      pipeline: [
        "start · a sail of ripstop panels painted on a canvas, carbon spars, a rippled beach heightfield, 7000 marram blades in clumps, a groyne, cumulus ray marched into a panorama, one static shadow map from the sun",
        "cpu · flight in the wind window (speed by window position, gravity on climbs and dives, turning by the line difference, edges and ground avoidance); a figure-of-eight autopilot when idle; verlet ribbon tails dragged into the air; bowed lines",
        "three.js · a sky with sun and the cloud panorama, an analytic sea with swell, sky reflection, sun glitter and surf, sand with ripples, wet band and wrack line, grass that bends in the wind, a sail that glows with the sun behind it",
        "post · bloom on the sun and glitter, ACES tone mapping, sRGB and dither",
      ],
      techniques: ["three.js", "flight model", "verlet ribbons", "procedural sea", "baked clouds", "instancing", "tone mapping"],
      notes:
        "The camera picks its own pitch and yaw from the kite, then is pushed just enough to keep the kite inside the middle of the frame, so loops near the edge of the window never leave the picture.",
      source: "src/effects/kite",
    },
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
      "You drift in a hot air balloon at sunrise, among dozens of others over a valley of soft eroded rock. Hold to fire the burner and climb; let go and you sink. Each height has its own wind, so height is how you steer.",
    explanation: [
      { title: "The flight", body: "A balloon has no rudder. Hold and the twin burners roar, two torn jets of flame lighting the rig and the inside of the envelope, the air heats, and after a lag you start to rise; let go and it cools and you sink. The wind turns with height: a low breeze one way, a middle layer drifting back, a faster high wind on top. Pilots steer by picking a layer, and so do you. Left alone, a pilot keeps you gently rising and falling between them." },
      { title: "The fleet", body: "Two dozen other balloons in eight gore designs float at their own heights and ride their own layers, so they slide past one another as the morning moves. Their envelopes glow when the low sun shines through the fabric and flare orange from the inside when their burners fire." },
      { title: "The valley", body: "A plateau of soft volcanic tuff cut by a winding network of steep valleys, the walls ribbed by gullies, fluted by rain and banded cream, rose and ochre. Fairy chimneys, capped, conical or worn to domes, grow out of the lower slopes in clusters, poplars line the fields and orchards on the valley floor, and the low sun from the left throws every wall, chimney and tree a long, soft shadow. Mist lies in the valleys and warms toward the sun." },
    ],
    rationale: {
      idea: "Being one of the balloons at sunrise over a rock valley, and steering the only way a balloon can: by height.",
      firstSeconds: "A striped balloon hangs close on the right, gently rising and falling, while dozens more drift at every distance over a sunlit valley of pink and cream rock under a dawn sky.",
      interaction: "Holding fires the burner and you feel the lag, then the climb, and the fleet and ground start sliding a different way as you reach a new wind layer; tap for a short blast, release to sink.",
      headline: "The valley floor along the bottom left is soft and hazy under the title; our balloon sits on the right.",
      nearest: "Sea Breeze flies a kite by its lines over a beach at midday; Daybreak is a slow vertical flight at dawn where height is the control and the other balloons show the wind.",
      risks: "Too heavy, so the terrain is two grids that follow the camera with shadows marched per vertex, chimneys and trees are placed on the GPU and only the placed ones drawn, the fleet is three instanced meshes, and the scene draws at about 2 megapixels. Too slow to feel, so the burner flame and envelope glow answer at once while the climb follows.",
    },
    technical: {
      insight: "A balloon is a heat store with a lag: burner heat raises lift, cooling bleeds it off, and the only steering is the wind at whatever height that leaves you.",
      pipeline: [
        "start · an atlas of eight gore designs painted on a canvas, a scalloped lathe envelope, instanced envelopes, baskets and cables for the fleet",
        "cpu · burner heat with lag, buoyancy and drag, ground clearance, three wind layers by height, a pilot that holds a wandering height when idle, a fleet that wraps round us",
        "three.js · a fine near patch and a coarse far grid that follow the camera, displaced by a valley network, an eroded fbm, gully ribs and strata, sun shadows marched per vertex, per-pixel normals with rain flutes, tuff bands, fields; a dawn sky; height fog integrated along each ray; envelopes lit through the fabric with burner glow",
        "gpu placement · a pass writes one texel per ground cell (where a chimney or tree stands, its height, its sun), read back every few seconds so only placed ones are drawn, and a sun shadow map of the ground, chimneys and trees over the near valley, redrawn only when they are re-placed",
        "post · bloom on the sun and flames, ACES tone mapping, sRGB and dither",
      ],
      techniques: ["three.js", "procedural terrain", "height fog", "instancing", "flight model", "tone mapping"],
      notes:
        "The terrain mesh is a fixed grid moved with the camera and snapped to its spacing, so the land is endless and never swims, and the CPU keeps its own copy of the height function for ground clearance.",
      source: "src/effects/balloon",
    },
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
      "Seventy glass marbles in a maple tray on a walnut table, in sun from an old window. The tray leans toward your hand, so the marbles pour after it and click together. Tap to rap the tray and make them hop.",
    explanation: [
      { title: "The tray", body: "The tray leans toward wherever your hand is, a few degrees at most, on a spring, so a quick move tips it and it settles. Left alone it is rocked gently, as if someone were holding it, and the marbles slosh from side to side. A press raps the tray where you pressed: the marbles there jump and scatter, the ones further off only twitch." },
      { title: "The marbles", body: "Cat's eyes with twisted coloured vanes inside clear glass, plain tinted glass in amber, cobalt, aqua, green and rose, opaque swirls in eight patterns, two big shooters and a pair of steelies. They roll in the tray's own plane, knock each other almost elastically, bounce off the walls, and turn as they roll, so the vanes and swirls tumble. With sound on, every knock is a fresh glassy click." },
      { title: "The light", body: "Late sun through an old sash window lays its bars across the tray and the table. Each glass marble focuses that sun into a small tinted spot inside its own shadow, every marble sits in a dark contact pool, and the glass and the steel reflect the window with its panes." },
    ],
    rationale: {
      idea: "A tray of glass marbles in window sun that you tilt with your hand, so they pour, roll and click.",
      firstSeconds: "Sixty bright marbles slosh slowly across a honey maple tray as an unseen hand rocks it, window bars lying across the wood and small coloured spots of focused sun sliding under the glass.",
      interaction: "Your hand is the low side of the tray: move it and the whole heap pours after it, which is what anyone does with a tray of marbles; a tap raps the wood and makes them jump.",
      headline: "The dark oak table in the lower left, outside the tray and away from the window patch.",
      nearest: "Cradle knocks five steel balls on a desk and Topple sets off a chain of dominoes; Cat's Eye is a heap of many small glass objects moved together by tilting their whole world, with the light they throw.",
      risks: "Too heavy, so one transmission pass serves all the glass, the marbles are four instanced meshes, the window is shadow-only geometry and the scene draws at about 2 megapixels. A clumped heap that sits still, so idle rocking keeps them moving and the rolling resistance lets them spread.",
    },
    technical: {
      insight: "Rolling marbles on a tilted tray are just 2D balls feeling 5/7 of gravity along the slope; the rest of the realism is light: glass that refracts, sun focused under it, and a window whose bars fall across everything.",
      pipeline: [
        "start · a room of cards for the reflections (window panes, ceiling, a cool side light), a swirl atlas of eight designs on a canvas, twisted four-petal vanes for the cat's eyes, a maple tray of rounded boxes, an oak table, and window bars that only the shadow map sees",
        "cpu · tilt on a spring toward the pointer or idle rocking; gravity in the tray's frame; four substeps of rolling with resistance, wall bounces, ball-on-ball impulses and hops after a rap; rolling turns each ball; the hardest knocks each frame become clicks",
        "three.js · transmission glass over coloured vanes, clearcoat swirls, polished steel, procedural oiled wood in boards, sun shadows through the window, tinted caustic spots and contact pools on the tray floor",
        "post · bloom on glints and caustics, ACES tone mapping, vignette, sRGB and dither",
      ],
      techniques: ["three.js", "transmission", "rigid body", "instancing", "procedural wood", "Web Audio"],
      notes:
        "A glass ball is a lens with its focus about half a radius beyond its far side, so the bright spot lands where a ray from its centre, away from the sun, meets the floor: inside its shadow, stretched along the light.",
      source: "src/effects/marbles",
    },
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
      "Five long panels of dip-dyed silk hang drying from a rail in an old brick hall, the windows glowing through them and a draught keeping them moving. Press on a panel to take hold of the cloth and pull it; let go and it swings back.",
    explanation: [
      { title: "The cloth", body: "Each panel is a grid of points held together by short links along, across and on the diagonals, with a weak bend so silk folds freely but hardly stretches. The tops are gathered onto six rings, so the cloth falls in folds from them. Air pushes on the cloth through its surface, so it billows and flutters in the draught from the windows rather than simply drifting." },
      { title: "Your hand", body: "Press anywhere on a silk and you take hold of the cloth at that spot. Drag and it follows your hand, pulling the rest of the panel into twists and folds; let go and it drops and swings back under the rail. A quick sweep of the hand without pressing pushes air through the panels." },
      { title: "The light", body: "The sun stands high behind the silks, beyond tall steel windows. Thin silk lets light through, coloured by its dye, so each panel glows where a window stands behind it and darkens where a pier does. Shafts of dusty sun slant down past the silks to a wet flagstone floor, where the dye colours the light and puddles mirror the windows." },
    ],
    rationale: {
      idea: "Dip-dyed silks drying in a bright hall that you can take hold of and pull.",
      firstSeconds: "Five tall silks in saffron, magenta, teal, indigo and coral sway in a draught in front of tall windows, glowing where the light comes through, with window patterns of sun on the floor.",
      interaction: "You hold real cloth: press on a panel and it comes with your hand, twisting and folding as you pull, and swings back when you let go, which is exactly what anyone wants to do with a curtain of silk.",
      headline: "The wet stone floor along the bottom left, under the hems.",
      nearest: "Mobile hangs rigid plates in a gallery and Windwall ripples metal fins; Dye House is soft cloth, simulated, that you grab and pull, lit from behind so its colour glows.",
      risks: "Too heavy, so the cloth is five small grids on the CPU with fixed iterations and long-range tethers instead of more iterations, and the scene draws at about 2 megapixels. Rubbery or plastic cloth, so stretch is stiff and squash soft, the tops are gathered into folds, and the light comes through the dye.",
    },
    technical: {
      insight: "Silk reads as silk from two things: it folds but never stretches, and light comes through it coloured by the dye.",
      pipeline: [
        "start · five particle grids gathered onto rings, an old hall of flaking limewashed brick with arched steel windows, oak trestles and copper vats",
        "cpu · Verlet steps with gravity and air acting through each point's normal; distance links with stiff stretch and soft squash; long-range tethers to the nearest ring; the grabbed point follows the hand on a plane facing the camera",
        "three.js · the silks as the sun sees them, drawn into a tint map that colours every beam and shadow; silk with wicked dye and slubs, lit through by the sun and by whichever window stands behind each pixel; wet flagstones that mirror the room; dusty shafts walked at a quarter of the size",
        "post · bloom on the windows, ACES tone mapping, vignette, sRGB and dither",
      ],
      techniques: ["three.js", "cloth simulation", "Verlet", "translucency", "tinted shadows", "tone mapping"],
      notes:
        "Long-range tethers keep every point within its rest distance of the nearest ring, which stops the long panels sagging longer under gravity without the cost of many more solver passes.",
      source: "src/effects/dyehouse",
    },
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
      "A red portable typewriter sits on a green leather blotter, typing a short letter by itself. Press any key and its type bar swings up and strikes the page with a clack. Press the space bar for a space and the lever for a return.",
    explanation: [
      { title: "The machine", body: "Forty round keys with chrome rings sit on levers in four stepped rows. Each key is linked to a type bar in the fan behind it, and a struck key swings its bar up to the printing point, where it hits the ribbon against the paper wrapped round the platen. The carriage then steps one letter to the left." },
      { title: "Your hand", body: "Press a key and it goes down, its bar flies up and the letter lands on the page with a clack. The space bar moves the carriage on, and the chrome lever on the carriage throws it back to the start of a new line. Six letters from the end of a line a bell rings, and at the end the carriage returns by itself." },
      { title: "The page", body: "Each letter is stamped once into the paper's own texture with a little ink variation, so it stays for good. The paper rolls up line by line as you type, and left alone the machine carries on typing its letter at a human pace." },
    ],
    rationale: {
      idea: "A real typewriter on a desk that you type on by pressing its keys, with every letter landing on the page for good.",
      firstSeconds: "A glossy red typewriter under a desk lamp, its type bars flicking up one after another as a letter types itself onto the page, carriage stepping, bell ringing near the line's end.",
      interaction: "Pressing a key does what a typewriter does: the key sinks, the bar strikes, the letter appears and stays, so you are writing, not stirring a field, and the space bar and return lever work too.",
      headline: "The green leather blotter and walnut desk along the lower left, in front of the machine.",
      nearest: "Side A is also a working machine on a desk, but it plays sound from a spinning record; Carriage Return is about keys, levers and marks that stay, a persistent page you build letter by letter.",
      risks: "Looking like a toy, so the body is rounded enamel with chrome, real key rows, a fan of type bars and a ribbon; letters too small to read, so the camera frames the page and the line being typed sits above the ribbon guide; a clack that sounds synthetic, so each strike is a fresh noise burst with a hollow frame thud and a brief metal ring, under a tenth of a second.",
    },
    technical: {
      insight: "A typewriter feels real when every press makes a mechanical chain you can see and hear, key down, bar up, clack, carriage step, and leaves a mark that never goes away.",
      pipeline: [
        "start · rounded enamel body, instanced key caps with a glyph atlas, chrome rings and levers, a fan of 40 type bars, ribbon spools, platen and carriage; paper as a curved strip whose texture is a 1024 x 2048 canvas",
        "cpu · ray test against caps, rings and levers; each strike queues a landing 45 ms later that stamps the glyph into the paper canvas, steps the carriage and plays the clack; returns ease the carriage home and feed a line",
        "three.js · walnut desk and green leather blotter, room environment for the enamel and chrome, a warm lamp with shadows and a cool window light",
        "post · bloom, ACES tone mapping, vignette, sRGB and dither",
      ],
      techniques: ["three.js", "instancing", "canvas texture", "Web Audio", "shadow maps", "tone mapping"],
      notes:
        "The page is never redrawn: each letter is stamped once into the canvas and the texture is uploaded only when a letter lands, so a full page costs nothing extra per frame.",
      source: "src/effects/typewriter",
    },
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
      "A ring of standing stones on a snowy moor on the shortest day of the year. The low sun throws long blue shadows across the snow. Drag sideways to run the day forward or back, and watch the sun set through the great stone gate.",
    explanation: [
      { title: "The day", body: "The sun follows its real path for 51 degrees north on 21 December: it rises in the south-east, climbs barely fifteen degrees and sets in the south-west after eight hours. The gate on the far side of the ring stands exactly on the line where it sets, so in the last minutes before sunset the sun stands in the gap and a blade of light runs between the stones' shadows across the snow." },
      { title: "Your hand", body: "Drag sideways and you hold time. Dragging right runs the day forward and dragging left runs it back, with a full screen worth about ten hours. The shadows sweep across the snow like the hands of a sundial. Flick and the day coasts on before it settles back to its own pace. Left alone, the day runs by itself and the long night passes quickly under the moon and stars." },
      { title: "The snow", body: "The snow is lit by the sun and by the blue sky in the shadows, and throws light back onto the stones. Wind has cut it into ridges and heaped it against every stone, and a line of footprints walks into the ring. Shadows are sharp at a stone's foot and soften the further they fall, and in the ice mist near sunset the light stands in shafts between the stones." },
    ],
    rationale: {
      idea: "A ring of standing stones on a snowy moor on the shortest day, where you drag the sun along its low winter arc until it sets through the great gate.",
      firstSeconds: "A low gold sun over the snow, long blue shadows of the stones stretching toward you and creeping round, glints in the snow, flakes drifting, the sun slowly sinking toward the stone gate.",
      interaction: "You hold the day: dragging moves the sun and every shadow sweeps across the snow like a sundial, and the reward is finding the moment the sun sits in the gate and its light runs down the ring toward you.",
      headline: "The snow in the lower left, a calm field of shadow and footprints in front of the ring.",
      nearest: "Daybreak is a dawn valley you steer a balloon over and Raking Light lets the pointer be the sun on a zen garden; Solstice scrubs time itself, on a real sun path, in a winter palette of snow and blue shadow.",
      risks: "Flat white snow, so it has blue sky shadows, wind-cut ridges, drifts, footprints and glints; stones that read as plastic pills, so they are split along flat planes, weathered and capped with snow; a washed-out milky look, so the sky keeps its blue above a narrow gold band; and cost, so there is one shadow map and the mist is lit at half the size.",
    },
    technical: {
      insight: "The interaction is time, and a low winter sun makes time visible: every minute moves shadows tens of metres across the snow.",
      pipeline: [
        "start · a moor heightfield on a grid dense near the ring, a finer patch near the camera, sarsen stones cut on the CPU by splitting planes and then weathered, snow lying on every ledge, a gate with a lintel on the sunset line, bent dry grass and bare winter trees on the far hills",
        "cpu · the solar hour from the drag with momentum, then the sun's elevation and bearing from latitude and declination, its colour through the air it crosses, sky and snow bounce light and an exposure that opens as the light goes",
        "three.js · one sun shadow map read with a blur that widens with distance from the stone; snow with wind-cut ridges, drifts, footprints and glints; stones with grain, lichen and lodged snow; a sky with cirrus, birds, twilight, moon and stars that also colours the haze; light shafts walked through the ice mist at half size; flakes moved on the GPU",
        "post · bloom on the sun and glints, ACES tone mapping, vignette, sRGB and dither",
      ],
      techniques: ["three.js", "solar position", "shadow maps", "procedural sky", "procedural geometry", "tone mapping"],
      notes:
        "The shadow edge is as wide as the real sun would make it: the distance from the stone that casts it, found in the shadow map, sets how far the samples spread.",
      source: "src/effects/solstice",
    },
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
      "You stand in a mossy cave behind a waterfall, with a forested valley glowing through the falling water. Put your hand in the water and it parts below you. Press to push it wide open and let the sun in.",
    explanation: [
      { title: "The water", body: "Water in free fall speeds up as it drops, so the curtain leaves the lip as a sheet, stretches and tears into strands and drops. It bends the valley behind it, catches the sun that stands behind it, and boils up in foam and spray where it lands in the pool." },
      { title: "Your hand", body: "Move over the water and it splits round your hand. The gap falls away at the speed of the water, so a quick sweep leaves a slanting wake and a still hand holds a clear window. Press and the opening grows, spray jumps off its edge, and sunlight comes through to the pool, the stones and the ferns." },
      { title: "The place", body: "Outside are limestone towers under rainforest, fading into morning haze. Inside, the wet rock mirrors the mouth of the cave, light from the pool ripples over the roof, and ferns and creepers hang from the lip with the daylight shining through their leaves." },
    ],
    rationale: {
      idea: "You are standing behind a waterfall, and your hand parts the water to show the valley outside.",
      firstSeconds: "A dark, mossy cave frames a bright curtain of falling water with green mountains glimpsed through it, ferns stirring at the lip and light rippling over the roof.",
      interaction: "Everyone wants to put a hand into falling water. Here the hand opens the view: the valley appears in the gap, the gap falls with the water, and the sun comes in after it.",
      headline: "The dark stones and shaded pool in the lower left.",
      nearest: "Misted wipes a foggy window and Dye House pulls hanging cloth. This is falling water in a real landscape, and what you open closes again by itself as more water comes down.",
      risks: "A flat white sheet, so the water is two torn layers with the valley showing between strands; a gap that looks cut out, so its edge is ragged and the wake falls with gravity; and cost, so the valley is drawn once and only the water, light and leaves move.",
    },
    technical: {
      insight: "Measured in fall time instead of metres, accelerating water moves at one steady rate, so its pattern stretches by itself and the wake of a hand is a plain shift of a small texture.",
      pipeline: [
        "start · a height map of limestone towers and a river, then one ray march of the forested valley into a mipmapped texture, drawn in strips; a cave arch, boulders, ferns and creepers built on the CPU",
        "sim · a 384 x 320 field in fall time that holds how far the water is parted, its sideways push and its foam, moved down by free fall and split by the swept hand",
        "three.js · two sheets of strands bending the valley, foam and spray at the foot, a pool that mirrors the mouth and the stones, wet rock and translucent leaves lit by what now stands in the opening",
        "post · sunlight marched through the spray at quarter size, bloom, ACES tone mapping, sRGB and dither",
      ],
      techniques: ["three.js", "fluid wake", "ray marching", "refraction", "planar reflection", "volumetric light"],
      notes:
        "The rock, pool and leaves all read the same field as the water, so opening a gap brightens exactly the stones the sun would reach through it.",
      source: "src/effects/falls",
    },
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
      "Two waffles in morning light, and you hold the honey. Move to drizzle a thin thread that coils where it lands. Press to pour, and it fills the pockets, spills over the ridges and runs down the side.",
    explanation: [
      { title: "The honey", body: "It is a real thick liquid. A thin smear hardly moves, a deep pool levels itself, and a full pocket climbs its ridge and runs into the next. Pour near the front edge and the drips there swell, creep down and spread the puddle on the plate." },
      { title: "Your hand", body: "The dipper hangs where you point. The thread needs a moment to fall, so it trails behind a quick hand and winds itself up under a still one. Press and it pours thicker." },
      { title: "The light", body: "Low sun comes past an olive branch on the sill. Honey takes the blue out of light first, then the green, so a film is pale gold and a full pocket is deep amber. You see the bottom of each pocket bent through it." },
    ],
    rationale: {
      idea: "You hold a dipper of honey over warm waffles, and it pours like the real thing.",
      firstSeconds: "Leaf shadows stir on a pink linen cloth, honey glows in the pockets of a waffle, and a thin gold thread drizzles on from above.",
      interaction: "Everyone knows how honey should move, so you want to play with it: draw a line, fill a pocket, tip it over the edge. What you pour stays, and goes on flowing after you let go.",
      headline: "The shaded linen in the lower left, plain cloth in front of the plate.",
      nearest: "Ebru drops paint on water and Behind the Falls parts falling water. Here you add a thick liquid to a real place, and the shape of the place decides where it goes.",
      risks: "Honey that looks like plastic, so its colour comes from its depth and it bends what lies under it; honey that runs like water, so its speed falls away steeply as it thins; and cost, so the table is worked out once and the honey runs on a 640 square grid.",
    },
    technical: {
      insight: "Breakfast is a height field. With waffles, plate and honey in the same map, one small flow rule gives filling, spilling and dripping, and one ray march draws it all.",
      pipeline: [
        "start · the waffles, plate and cloth as a 2048 square height map with slope and openness to the sky, and the path of every drip down the crust",
        "sim · honey depth on a 640 square grid, 240 steps a second: each cell passes honey downhill at a rate that grows with the cube of its depth, to near and farther neighbours in turn; then its slope and the sun that reaches it",
        "three.js · a ray march of the height field with refraction, absorption by depth and reflections of the room; berries, cup and dipper as meshes; the thread rebuilt each frame from where your hand has been",
        "post · depth of field, edge smoothing, bloom, ACES tone mapping, sRGB and dither",
      ],
      techniques: ["three.js", "thin film flow", "height field ray marching", "refraction", "absorption", "depth of field"],
      notes:
        "On a steep wall the film has to be measured across the wall and not straight down, or honey falls off the side like water.",
      source: "src/effects/honey",
    },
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
      "The inside of an old music box. Every pin on the brass cylinder is a note of Silent Night. Turn the crank, roll the cylinder or strum the steel comb, and it plays at your speed, backwards too.",
    explanation: [
      { title: "The pins", body: "The tune is written on the cylinder. A pin lifts a steel tooth, lets it slip, and the tooth sounds. The pins between the teeth belong to other tunes and pass through without touching." },
      { title: "Your hand", body: "Take the ivory handle and turn it, or press on the brass and roll it. Quick hands make a quick tune, and turning back plays it in reverse. Move along the steel teeth to strum them like a harp. Let go and the spring takes over again." },
      { title: "The sound", body: "It stays silent until you press. Each tooth rings with the overtones of a steel bar held at one end, inside a small wooden box. The button above mutes it." },
    ],
    rationale: {
      idea: "A music box that plays Silent Night from the real pins on its cylinder, and you turn it.",
      firstSeconds: "A golden cylinder set with pins rolls against a steel comb in blue velvet. Teeth lift, slip and flash, and tree lights glow far behind.",
      interaction: "The pins are the notes, so your hand plays the tune: slow, fast, backwards, or straight on the comb. You see why each note sounds.",
      headline: "The shaded velvet in the lower left, plain cloth in front of the brass plate.",
      nearest: "Rondo is a drawn sequencer, Side A plays a record and Carriage Return has keys. Here the score is a solid thing that you turn by hand.",
      risks: "Brass that looks like a toy, so it mirrors the machine around it; a tinny tone, so each tooth has the overtones of a real steel bar; and sound that starts by itself, so it waits for a press.",
    },
    technical: {
      insight: "There is no player behind the music. The angle of the cylinder is the only clock, and a note sounds when its pin passes its tooth, so speed, rests and playing backwards need no code of their own.",
      pipeline: [
        "start · the carol as 172 pins on one turn of the cylinder, more pins for tunes that are not playing, a comb of 46 teeth, a gear train with a crank and a fan, and folded velvet",
        "each frame · the hand or the spring turns the cylinder; pins bend teeth, teeth slip and ring, and sweeping the comb plucks what you pass",
        "three.js · every metal traces its reflection against the cylinder, the comb, the bedplate and the velvet before it asks the room, over turned, lapped and swirled finishes",
        "sound · Web Audio tones built from the partials of a clamped steel bar, with the resonance of the box and a small room",
        "post · depth of field, edge smoothing, bloom, ACES tone mapping, sRGB and dither",
      ],
      techniques: ["three.js", "traced reflections", "instancing", "bending in the vertex shader", "sound synthesis", "depth of field"],
      notes:
        "Scratches spread a reflection but do not tear its outline, so the trace uses the plain surface and only the blur uses the scratched one.",
      source: "src/effects/musicbox",
    },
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
      "A red steam train runs through an alpine valley built on a table. Take hold of it and push it along the rails, or tap one of the two lines home and the signals turn green for the way you chose.",
    explanation: [
      { title: "The train", body: "Take hold of the engine or a coach and it goes where your hand goes, forwards or backwards, wheels and rods turning with it. Let go while it moves and it rolls on until the engine takes over again." },
      { title: "The points", body: "There are two ways home: over the viaduct, or past the station and across the red bridge. Tap a line and its lamps turn green one after another, the signal arms swing, and the train goes that way next time round. Amber means it is still on the other one. Left alone, it takes turns." },
      { title: "The sound", body: "It stays silent until you press. Then you hear the engine, the wheels over the rail joints and the click of the points. Tap anywhere else for the whistle. The button above mutes it." },
    ],
    rationale: {
      idea: "A model railway on a table: push the train by hand and choose its way home.",
      firstSeconds: "A red steam train crosses a stone viaduct over a turquoise lake, steam drifting past a crag in low sun.",
      interaction: "It is what everyone wants to do with a model railway. The train follows your hand and rolls on when you let go, and the line you tap decides where it goes next.",
      headline: "The dark wooden edge of the layout and the table in the lower left.",
      nearest: "Daybreak flies over a landscape and Topple sets off a chain. Here you handle a toy that keeps running, and pick its route.",
      risks: "Looking like plastic, so the stone, rock, steam and water are made to hold up close; cost, so everything that stands still is merged or instanced; and an oval that gets dull, so there are two ways round.",
    },
    technical: {
      insight: "The railway is surveyed, not modelled. The land is a function, the track is a curve, and wherever the two disagree the code digs a cutting, raises a bank, builds a viaduct or bores a tunnel.",
      pipeline: [
        "start · three stretches of track laid as curves, the land cut and filled around them, then arches, a truss bridge, a village, a station and rooted trees placed where the ground allows",
        "each frame · the hand or the engine moves the train by distance along the rails; every car sits on its own two bogies, and points only change where no wheel stands",
        "lake · half-size planar reflection of the bridges, the crags and the sky, over a bed that sets the colour by depth",
        "steam · puffs on the beat of the wheels, lit from the sun's side, carried by a light wind",
        "post · depth of field, bloom, edge smoothing, ACES tone mapping, sRGB and dither",
      ],
      techniques: ["three.js", "procedural terrain", "instancing", "planar reflection", "sound synthesis", "depth of field"],
      notes:
        "Pushing looks for the place on the track nearest your hand on the screen, a little way each side of where you took hold, so the train never jumps to the far side of the loop.",
      source: "src/effects/railway",
    },
    accent: "#ff7a5c",
    maxDpr: 1.25,
    controls: [
      ctl("volume", "Volume", 0, 1, 0.01, 0.6),
      ctl("pace", "Pace", 0.4, 2, 0.01, 1),
    ],
    create: threeEffect(() => import("./railway/scene").then((m) => m.default), threeBlit, [0.42, 0.55, 0.64]),
  },
]

export const EFFECTS: readonly HeroEffect[] = ENTRIES.map((e) =>
  "wgsl" in e ? { ...e, create: fullscreen(e.wgsl, e.controls, e.renderScale, e.smooth) } : e
)

export type { HeroEffect } from "./types"
