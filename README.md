# Afterimage

Live interactive pictures, one at a time, built with
[vgpu](https://vgpu.sh) and [three.js](https://threejs.org).

The site is a vertical feed of full-screen effects with scroll snapping, newest
at the top. A new one lands most days: the first thirteen are the original
collection, everything from No. 14 on is a daily drop with a publish date. Scroll,
swipe or press ↓ for older ones; the tick rail on the right and the Archive (with search)
jump straight to any of them.

Only the screen in view, the next two and the one before hold a canvas. The one in
view is built first and the others follow one at a time, so the next screen is
ready before you swipe to it. A blur of the effect's picture stands in if it is
not. Everything further away is a
flat gradient in its accent colour, so the feed can grow to a year of daily
effects without a year of GPU surfaces. The interface stays at the
edges: a wordmark, Archive and About at the top, and at the bottom a small pill
with Tune (the controls, collapsed by default), Info, pause and fullscreen, beside
a scroll cue that stays until the feed has moved once. Fullscreen leaves the picture
and a close button, and holds the feed still so that every touch is the effect's.

The page is deliberately quiet about how any of it works. A visitor gets the
image, its name, two short sentences behind Info and up to three controls. The
architecture lives here in the README, and the thinking and implementation notes
for each effect live in `docs/effects/<id>.md`, rather than standing between a
visitor and the moving picture.

One `Gpu` runs the whole page, and `src/lib/stage.ts` drives every `Surface` on
it from one `requestAnimationFrame` loop. The page only shows one canvas now, but
the stage still supports several (the headless scripts and any future preview
use it), so they share pipelines, bind groups, samplers and shader modules
instead of allocating a fresh set per canvas. Giving each canvas its own
`frameLoop` looks tidier and is wrong: every loop advances vgpu's frame clock, so
time would run as many times too fast as there are canvases.

```bash
npm install
npm run dev          # http://localhost:5177
```

Needs a WebGPU device: Chrome/Edge 113+, or Safari 26. Node 22.18 or newer,
because the headless scripts import `.ts` files directly. The dev port is 5177
with `strictPort`, so a busy port fails loudly instead of moving; `shots.sh` and
`.claude/launch.json` both assume it.

## The effects

| # | Effect | What it exercises | Controls |
|---|--------|-------------------|----------|
| 01 | **Flux Field** | 7,000 silk threads traced through curl noise in compute every frame, instanced strips from storage, anisotropic sheen, shadows from a height buffer; the hand combs the current | current, length, sheen |
| 02 | **Event Horizon** | 180-step geodesic integration per pixel, shearing gas with body on staggered clocks, relativistic beaming, lensed galaxy; press drops a cloud of gas in | disk, orbit, tilt |
| 03 | **Deep Water** | wave heightfield solved per pixel by a safe walk and slope-aware Newton steps, clouded sunset sky mirrored in it; hold raises the swell | swell, chop, sun |
| 04 | **Membrane** | a brain coral grown by 12 Gray-Scott passes per frame on an `rgba16float` ping-pong pair, cubic height, self-shadow, caustics; flinches from the hand, press grazes it | feed, kill, relief |
| 05 | **Ink** | incompressible fluid: advection, vorticity confinement, 16 Jacobi pressure steps on a small grid, three absorbing inks on a finer one | vorticity, dissipation, dye |
| 06 | **Lattice** | 1,280 ceramic prisms moved whole in the vertex stage over an ember core, shadow map, offscreen depth target | displace, facets, spin |
| 07 | **Murmuration** | 3D O(n²) flocking in compute with contagious alarm, 19,200 instanced beating birds, dusk marsh that mirrors them; the pointer is a falcon | cohesion, separation, speed |
| 08 | **Liquid Chrome** | sphere-traced droplets rising from a chrome pool, softboxes with real positions, magnet pull and strike rings | melt, spin, exposure |
| 09 | **Prism** | cut dichroic stones on a white table: Voronoi cells closed into convex solids, six colours traced through their facets, coloured shadows | shards, refraction, dispersion |
| 10 | **Aurora Veil** | curtains marched through 44 layers of high air over a ray-marched snow range and a lake that mirrors them | brightness, drift, fringe |
| 11 | **Iridescent Silk** | shot silk in pleated folds: anisotropic satin light, a ramp of dyes picked by the lean of the cloth, a grip that twists it into a rosette | fold scale, film, sheen |
| 12 | **Tesla Arc** | sphere-traced coil in a wet brick power hall lit only by its own forked bolts, which strike the hand | energy, chaos, fire rate |
| 13 | **Truchet** | Truchet maze of round glass tubes marched in a thin slab over brushed steel, light summed along the arcs, arc-length pulses, charge from the hand | tile scale, flow, charge |
| 14 | **Lowlight Harbor** | pixel-art harbour town with hashed houses and lit windows, gully-lit ridges, turning lighthouse beams, Bayer dither onto an indexed 16-colour palette, mirrored water | palette, resolution, lamp |
| 15 | **Overprint** | three rotated cosine halftone screens, subtractive ink overprint, plate misregistration, magnifier remap | screen, register, ink |
| 16 | **Letterlight** | per-cell sphere trace of a marble head lit by a moving lamp, coverage-sorted glyph ramp from a bit-packed 5×7 font, typed soft shadow, press ripple that resets the type | type size, lamp, spin |
| 17 | **Windwall** | hinged mirror flaps ray-met in perspective by a short cell walk, procedural dusk street reflected in each, torn gust fronts, lamplit gaps | wind, fins, glow |
| 18 | **Misted** | a wet shopping street rendered small and blurred for the fog, feedback clear and water mask with capsule wipes and patchy refog, drops that refract the street upside down, analytic running drips | brush, refog, drips |
| 19 | **Raking Light** | persistent gravel height field raked by a dragged seven-tooth head, marched boulders with moss and lichen, Voronoi pebbles, furrow and stone shadows from a low sun | rake, depth, drift |
| 20 | **Ferro** | tilted height-field march with bisection, field-gated hexagonal spikes that lean along the field, smooth-union pool on a damped spring, tone-averaged supersampling on the fluid, yellow clear-coated lacquer | field, spikes, pull |
| 21 | **Chladni** | finite-volume sand on a 512² r32float grid drifting to the nodal lines of ten plate modes, heat-blued steel whose reflection bends with the standing wave, grains in flight, a press knocks the plate | bow, sand, tempo |
| 22 | **Thermochrome** | ping-pong heat field with diffusion and cooling, palm prints from a hand SDF with pads, joints and palm lines, thirteen-stop liquid crystal palette, crumpled foil facets | warmth, cool |
| 23 | **Harmonograph** | damped two-pendulum curves pushed by the pointer, persistent ink buffer inked only inside the frame's swept box, gold lines lit from their own thickness, green cotton card, brass arms | speed, weight, damping |
| 24 | **Moiré** | two box-filtered ring discs in tinted acrylic multiplied on a light table, top disc slid by the pointer and dented by a press, ring shadows, edge glow, brass pins, fringes from interference alone | pitch, scale |
| 25 | **Lido** | wave equation on a patch of pool, caustics gathered from 121 neighbouring slopes, refracted mosaic and lane line, marched rubber ring on springs, limestone deck under a palm's shadow | sun, depth, wake |
| 26 | **Survey** | drifting five-octave terrain plus a hand-raised ping-pong layer read through a cubic B-spline, derivative-antialiased contours, index contours and depth-spaced water-lines, hill shading | detail, lift, wear |
| 27 | **Vigil** | five tiers of coloured votive glasses, a damped spring per flame driven by pointer air, layered glass, wax and flutes, brass shelves with reflections, candles blown out, relit by a still hand or a neighbour | breath, warmth |
| 28 | **Meadow** | five hashed rows of backlit grass, barley, wheat, brome and poppies bent by travelling wind and a 384 by 5 spring strip the hand drags and parts, light through every leaf, wooded ridges in haze | wind, glow, brush |
| 29 | **Noctiluca** | night shore from the beach: ground-plane projection, rays run into swells that spill at their peaks and roll in as white water, a glow field advected by the swash and excited by breakers and the pointer, haze plus thresholded sparks on two rotated grids | surf, glow, linger |
| 30 | **Kintsugi** | a sphere-traced bowl turning on red lacquer, warped Voronoi fractures on its flattened glaze, gold flowing one texel per step along a precomputed mask with loss and heat, a press floods every seam, window reflection broken per shard | reach, pour, shine |
| 31 | **Calibre** | watch movement from layered distance fields in a gold case, gear teeth by folding the angle into one sector, anisotropic highlights for perlage, Geneva stripes and soleil, per-layer lamp shadows, escapement-timed ticks, rotational motion blur on the balance | lamp, rate |
| 32 | **Ensō** | ink on washi as a ping-pong of wet pigment, settled pigment and water, soaking along the fibres with a drying-edge rim; a visible bamboo brush whose clumps of hair each run dry at their own moment, pressure from hand speed | ink, brush |
| 33 | **Lantern Night** | up to 44 CPU-driven paper lanterns lit from their flames over an afterglow sky, mist-banked ridges and drifting hashed far sparks, lake reflection drawn into streaks by ripples, pointer as warm air and press to release | glow, lanterns |
| 34 | **Ebru** | paper marbling as a list of exact area-preserving moves (drops, stylus strokes, combs) replayed backwards per pixel with a carried Jacobian for antialiased edges, finished moves baked into a texture, tray redrawn only when a move changes; press to drop paint, drag to pull a stylus | drop size, stylus |
| 35 | **Rack Focus** | gathered bokeh on a blue-hour avenue after rain: fronts, windows, shops, lamps and cars at real distances drawn as their circles of confusion, facades mirrored in wet asphalt, still street kept until focus moves, focus on a critically damped spring toward the depth under the pointer | aperture, exposure |
| 36 | **Koi** | three.js garden pond from above, in metres: koi bent along a 13-joint spine with painted coats and rayed fins; thousands of river stones drawn once and relit each frame; a wave-equation surface whose slopes throw a real net of light on stones and fish; trees' shade, lily pads and a flower; hold still and they come nose in, sweep and they bolt, press to feed | light, ripples |
| 37 | **Side A** | a record deck from above under a still lamp, the pointer moving your eye: anisotropic groove reflection from dot(T, H) with diffraction fringes per wavelength, dust and scratches that glint as they turn, printed label, machined keys, pitch fader and tonearm reflecting a room environment with projected soft shadows, straight-grained walnut veneer; press to hold and scratch the record, motor torque brings it back; working START, 33/45 keys and pitch fader, opt-in Web Audio surface noise played at platter speed | volume, lamp |
| 38 | **First Snow** | a garden table under fresh snow in perspective: ping-pong depth field with rounded trenches, diffused ridges and slow refill, ray marched with low sun, blue shadow, light through thin edges and crystal glints, tree shadow, winterberries, blurred garden; an unseen finger draws a heart | tip, sun, snowfall |
| 39 | **Cradle** | a Newton's cradle on a sunlit desk, ray traced: steel balls mirroring window, wall, walnut and each other, paned sunlight with the cradle's sharp shadow; CPU pendulums with sequential-impulse knocks, grab a ball on its arc, synthesized clacks | volume, air |
| 40 | **Mobile** | a hanging mobile in a gallery: six arms balanced from the plates' areas turning under room air, the hand's air (pointer velocity, passed up the chain) and a grabbed plate; plates as bent-ellipse outlines on vertical planes and wires as capsules, antialiased from neighbouring rays; two spotlights with cones, wall and floor shadows from outline distance against a lamp-size penumbra | air, light |
| 41 | **Lancet** | three stained glass lancets in a stone chapel: medallion glass with leading, clustered shafts and capitals, colour projected through the windows onto worn chequered marble, a pillar and drifting dust; pointer is the sun, holding down parts the clouds | haze, clouds |
| 42 | **Swell** | op art chequer printed on glossy rubber: slow folds and lens-shaped swellings warp the board without tearing it, superellipse dots open from square to round with height, inks graded foot to crown, softbox gloss, marched shadows; the hand's swelling rides damped springs | rows, colour |
| 43 | **Quasicrystal** | Penrose tiling of glazed rhombs solved per pixel from de Bruijn's pentagrid: four candidate crossings per family pair find the rhomb, colour blooms round the ten-fold star into cream relief; the pointer drives the phason shift on a spring so hexagons of tiles flip while the tiling stays perfect, and tiles that differ from a lagging copy crossfade old to new with a warm glow | scale, colour, reach |
| 44 | **Isobar** | weather from orbit: a baked Earth under a cloud deck whose noise is twisted round every low, lit and shadowed by a low sun, with atmosphere and limb; isobars every 4 hPa, geostrophic wind streaks coloured by speed, H/L labels; the pointer is a low that deepens until an eye opens | storm, density, chart |
| 45 | **Glyph Tide** | a mechanical flip dot board in perspective: one texel of state per disc, tide of warped noise as a Bayer halftone, waves that clear and spell a sentence in a 5x7 face, ray-met tilting discs with lamp shadows; hand turns discs, press sends a wave | rows, colour |
| 46 | **Papercut** | ten sheets of coloured card cut along contours of a slowly warping landscape and stacked with air between: parallax from one sample and its slope, shadows offset and softened by how many sheets they fall, card tooth, sag and white cut edges; the pointer leans the viewpoint and raises a hill | depth, colour |
| 47 | **Rondo** | a round 16 step, 8 note instrument: spun aluminium with silicone pads lit from beneath, light spilling over the metal, a turning knob as the playhead; tap or drag to write, synthesized pentatonic plucks and echo once sound is on; untouched, it rewrites itself | tempo, volume |
| 48 | **Perihelion** | slingshot comets past a sun, a ringed giant and a blue world in a nebula painted once: inverse-square gravity with Verlet substeps, flights laid as segments on a fading long-exposure plate, tails blown away from the sun; press and pull back to aim along the predicted path, release to throw | gravity, exposure |
| 49 | **Vanishing Point** | flight through an endless enfilade of thick painted plaster walls over a pool: 28 walls walked per pixel, openings morphing circle, hexagon, square, triangle, one bounce off the water, sun reaching each wall only through the doors before it; hold to accelerate, pointer steers and banks | cruise, glow |
| 50 | **Lathe** | draw beside the lathe and a vessel of reticello glass takes that silhouette: 32 profile radii on springs, an orthographic ray through the surface of revolution gathering tint, twisted cane and studio reflections at up to four crossings, brass chuck, torch flame and cooling glow | spin, glow |
| 51 | **Découpé** | gouache cut-outs over a patchwork of painted sheets: branching weeds, oak leaves and flowers as distance fields with ragged scissor edges, brush relief, white paper cores and uneven contact shadows; pick up, drag and drop pieces, tap to cut one, an unseen hand rearranges | shadow, grain |
| 52 | **Quarter Turn** | a floor of inlaid maple blocks in window light: nine ray-box tests per pixel, figures let in as distance fields with fine joints, painted or bare, worn edges, soft shadows from raised blocks; tap lifts a block and turns it a quarter, drag turns a stroke, idle waves spread like dominoes | tile size, wood grain |
| 53 | **Whirl** | a kinetic sculpture of 32 lacquered spheres on steel arms and 16 brass beads in a coral photo studio that you flick to spin: analytic ray tracing with penumbra shadows and one mirror bounce through the whole set; turns that open to the hand, angular momentum with friction, flare with speed, top lag and lean on springs | drive, gloss |
| 54 | **Siesta** | the first three.js scene: afternoon sun through a wooden venetian blind into a furnished room; sun on every surface, the beams in the air and the dust all from one analytic window-and-slat formula, baked procedural oak, plaster, cloth and brass, half-resolution volumetric beams, ACES once; drag tilts the slats | hour, haze |
| 55 | **Shoal** | three.js underwater: a bait ball of 1400 sardines milling over a coral reef under a sunlit surface; grid flocking with fear passed fish to fish, analytic caustics on every material, half-resolution light shafts, absorption from depth, Snell's window; hold to feed, sweep to startle | shoal, light |
| 56 | **Topple** | three.js domino run: 1600 lacquered boards in a spiral whose painted backs open into a pinwheel as they fall; one angle limit per board, clamped from the far end back, carries the knock, the wave and the leaning stack; depth of field from depth | speed, focus |
| 57 | **Hanami** | three.js cherry tree in full bloom, backlit by a low sun: rooted recursive tapered-tube bark, 30k bunches of flowers with the light through the crown counted per bunch and 2600 loose petals all bent by one sway function, petals lit by light coming through them, depth of field; swipe for a gust, tap for a puff | breeze, focus |
| 58 | **Snow Globe** | three.js water globe on a walnut base by a winter window: a transmissive glass sphere refracts a snowy village with lit windows, 4200 flakes and glitter simulated in the globe's frame (slosh, lingering swirl, eddies), settling on roofs; press to lift it, shake to make it snow | vigour, focus |
| 59 | **Sea Breeze** | three.js dual-line stunt kite on a sunny beach: flight in the wind window (a point on a sphere round your hands with a heading), three verlet ribbon tails dragged into the moving air, bowed flying lines, cumulus marched once into a panorama, an analytic sea with surf and sun glitter, rippled sand with a wet band and wrack line, marram grass and a groyne; press and drag to steer, hold for power, tap to tug | wind |
| 60 | **Daybreak** | three.js hot air balloon flight at dawn: burner heat with lag and buoyancy, three wind layers by height so height steers, a fleet of instanced balloons glowing through the fabric, an endless eroded tuff valley on a camera-following grid with marched sun shadows, fields and trees, height fog along each ray; hold to burn, tap for a blast | pace |
| 61 | **Cat's Eye** | three.js tray of seventy glass marbles in window sun: tilt on a spring toward the pointer (rolling at 5/7 g along the slope), ball impulses, hops after a rap, rolling rotation; transmission glass over twisted cat's eye vanes, clearcoat swirls, steelies, tinted caustic spots inside each shadow, contact pools, procedural walnut and maple, window bars cast by shadow-only geometry, synthesized glass clicks | volume, tilt |
| 62 | **Dye House** | three.js dip-dyed silks drying in an old brick hall: five Verlet cloth grids gathered onto rings, air acting through the cloth's normals, stiff stretch and soft squash links with long-range tethers, grab and pull on a camera-facing plane; light through the dye from the sun and from whichever window stands behind, a tint map that colours the shadows on a wet flagstone floor, dusty sun shafts | draught |
| 63 | **Carriage Return** | three.js red enamel typewriter on a walnut desk: instanced key caps with a glyph atlas, a fan of 40 type bars that swing to the printing point, ray-tested keys, space bar and return lever; each letter stamped once into a canvas paper texture that feeds up line by line; synthesized clack, bell and carriage return; types its own letter when left alone | volume, pace |
| 64 | **Solstice** | three.js standing stones on a snowy moor at the winter solstice: the real sun path for 51 degrees north, drag scrubs the hour with momentum, a gate on the sunset line; sarsen stones split along planes and weathered, wind-cut snow with drifts and footprints, shadows that soften with distance, light shafts in ice mist, a sky with cirrus, twilight, moon and stars | day speed, snowfall |
| 65 | **Behind the Falls** | three.js cave behind a waterfall: a rainforest valley ray marched once into a texture, two torn sheets of water refracting it, a wake field laid out in fall time that a hand parts, pool reflections with stones, wet moss rock, translucent ferns, sunlight through the gap | flow, hand size |
| 66 | **Slow Pour** | three.js breakfast: honey as a thick film flowing on a height field of waffles and plate, ray marched with refraction and absorption by depth, drips that swell and creep as they are fed, a thread that lags and coils under the dipper | warmth, pour |
| 67 | **Silent Night** | three.js music box: the carol as pins on a brass cylinder that lift and slip the teeth of a steel comb, a gear train you can crank by hand, metals that trace reflections of the machine itself, tufted velvet, tones synthesized from the partials of a clamped steel bar | volume, pace |
| 68 | **Branch Line** | three.js model railway on a table: a train you push by hand along two routes through an alpine valley, land cut and filled around the track, stone viaducts, steel truss, layered limestone crags, planar lake reflection, signal lamps, steam and synthesized railway sounds | volume, pace |
| 69 | **Three Mirrors** | three.js kaleidoscope: three leaning mirrors make 120 pictures of one cell of loose cut glass, closing into a globe; stones traced from plane to plane with absorption and dispersion, a small rigid body simulation in three layers, glowing enamel core, its pattern thrown on the wall, synthesized glass sounds | volume, pace |
| 70 | **Singing Ice** | three.js frozen lake: cracks grown node by node and hung in the ice as sheets drawn where refraction puts them, gas bubbles, planar mirror, a ridge of slabs traced from plane to plane, their light on the lake, flying chips and powder, synthesized ice sounds | volume, wind |
| 71 | **Helium** | three.js foil balloons: flat sheets cut, welded and blown up in a baked simulation, reflections of a panelled room and of each other, sun thrown off the foil onto wall and floor, planar mirror in the oak, ribbons and hose, foil confetti, synthesized gas and crackle | volume, draught |
| 72 | **Shepherd** | three.js moon in the rings of a giant planet: every lane of ice simulated on the GPU with its own swing and orbital shear, drawn as one displaced sheet that shades and shadows itself, near ice broken into pieces lane by lane, instanced blocks and spray, warped cloud bands | pace, spray |
| 73 | **Tilt** | three.js pinball machine painted in fruit: steel ball stepped 1500 times a second against the same layout the table is built from, artwork, plastics and lamps drawn in code, planar mirror in the lacquer, chrome that traces the playfield, a game that plays itself until pressed, synthesized chimes and coils | volume, pace |
| 74 | **Salute** | three.js New Year's fireworks over a whitewashed harbour town: some eight hundred houses built in code and lit once into buffers, every shell a real light with its own shadows walked over a height map of the roofs, stars and glitter worked out on the GPU from their moment of birth, lit smoke, the whole of it mirrored in the harbour, synthesized booms and crackle | volume, pace |
| 75 | **Morning Glory** | three.js climbing plant in a sunlit courtyard: shoots that crawl over a distance field of the walls after your finger, every leaf and flower opened in the vertex shader from its moment of birth, light through leaves, sky and bounce light traced once into buffers | vigour |
| 76 | **Cloudburst** | three.js square seen from above, where your hand is the rain: 216 walkers with goals, elbow room and umbrellas, posed in the vertex shader, a ground that remembers where it is wet, paving drawn once and relit, puddles that mirror the crowd | bustle |

## Copy

Each effect carries two pieces of copy, and there is no third:

```ts
tagline  // one sentence about the image. Archive and link previews.
summary  // the Info card: what it is, then what your hand does. At most 150 characters.
```

`techniques` only feeds the Archive search. Everything else worth writing down,
the six answers and the implementation notes, goes in `docs/effects/<id>.md`,
which the site does not ship.

`category` is a plain word (Particles, Water, Fractal) rather than a technique,
because `ray integration` printed above a picture of a black hole tells a visitor
nothing they came to find out.

## Links

The effect id is its URL slug, so `/ink` is a link to Ink and the address bar
follows whatever is on screen. Old `/ink/how-it-works` links redirect to `/ink`.

`/` is the top of the feed, the newest effect. The newest effect also answers at
its own `/<id>`, and that is the link to share, because `/` moves on tomorrow. Opening `/<id>` lands on that
screen of the feed without animating there.

The address bar follows the scroll with `replaceState`, never `pushState`:
scrolling through twenty screens should not take twenty presses of Back. The
screen counted as on view is the one an `IntersectionObserver` sees at 60% or
more, and the URL and title are written from it.

The index entries and the wordmark are anchors carrying a real `href`, so
right-click, cmd-click and "copy link address" all behave; the click handler only
takes over the plain left click.

`vercel.json` rewrites everything to `index.html`. Rewrites run after the
filesystem check, so real assets are still served as themselves.

## Controls

Each effect declares one to three knobs. For a single-pass effect the control
`key` is also the name of a `Params` member in its WGSL, so adding a knob is one
line in the registry and one `f32` in the shader:

```ts
ctl("swell", "Swell", 0.2, 2.2, 0.01, 1)   // registry
```
```wgsl
struct Params { res: vec2f, mouse: vec2f, time: f32, swell: f32, wind: f32, sun: f32 }
```

Multi-pass effects read theirs off `inputs.controls` and decide what to do with
them: Membrane feeds `feed` and `kill` straight into the reaction term, Flux
Field turns `persistence` into the length of its threads.

## Layout

```
src/
  main.tsx          mounts App, imports index.css
  App.tsx           the whole page: the feed, the chrome over it, and the sheets
  index.css         Tailwind, our tokens and the few utilities the page uses
  shaders/          single-pass effects, one .wgsl each, plus common.wgsl helpers
  effects/
    types.ts        the EffectInstance / HeroEffect contract
    fullscreen.ts   adapter for the single-pass shaders
    index.ts        the registry the page renders from
    flux/           compute-traced threads + instanced strips (3 shaders + pipeline.ts)
    reaction/       Gray-Scott ping-pong (3 shaders + pipeline.ts)
    ink/            incompressible fluid on two grids (6 shaders + pipeline.ts)
    boids/          compute flocking + instanced draw (3 shaders + pipeline.ts)
    lattice/        loose plates, a shadow map and a depth target (5 modules + pipeline.ts)
  lib/
    gpu.ts          the one Gpu for the page
    stage.ts        surface lifecycle and the single rAF loop
    rehearse.ts     compiles an effect's pipelines before its first frame
    breathe.ts      long work in short slices, so building never holds the page
    use-mounted.ts  which screens hold a live effect, and when they are built
    reflect.ts      stands in for vgpu's shader parser with answers from the build
    baked.ts        unpacks what `*.bake.ts` modules worked out at build time
    utils.ts        `cn`, a falsy-dropping class joiner
  components/
    shader-view.tsx the canvas element every Surface attaches to
scripts/
  lib/              shared by the build and the headless scripts: registry parsing, baking, frame statistics
```

Each multi-pass effect splits into a `pipeline.ts` that takes its WGSL as
arguments and an `index` entry that supplies them. That is what lets the same
pipeline run under Vite (through `@vgpu/wgsl/loader-vite`) and under plain Node
(through `resolveShader`), so the headless scripts test the code that ships.

## Verification

I tuned none of this by eye in a dev server. Every shader went through
`vgpu check`, then a headless Dawn render whose pixels I read back and looked
at as numbers. `scripts/render.mjs` reads each shader's `Params` struct through
`reflectSource`, so it fills whatever controls that shader happens to declare
rather than assuming a fixed uniform shape.

These five are the gate, and the first four need nothing but Node:

```bash
npm run typecheck           # tsc -b --noEmit
npm run lint                # oxlint
npm run build               # tsc -b && vite build
npm run check:browser       # mounts every effect in real Chromium WebGPU
npm run check:registry      # registry invariants: "71 effects checked, 0 problems"
npm run check:wgsl          # every .wgsl file: "27 shaders checked, 0 failing"
```

`check:wgsl` prints a line per shader only for the ones that fail, and the
summary either way. To see a shader's reflection, run `vgpu check` on it
directly. It is fifth rather than first because `vgpu check` validates through
Dawn where it can find an adapter, which is why CI runs it as a separate,
informational job.

The rest need an adapter outright, so they run on my machine:

```bash
npm run doctor              # confirm this machine can acquire an adapter and render
npm run render              # render all 12 single-pass shaders to out/*.png via Dawn
npm run render -- aurora --t=3,14 --w=960 --h=540
npm run render -- ocean --set=swell=2.0   # override one control, repeatable
npm run render:multipass    # step flux, ink, boids, lattice and reaction 120 frames each
npm run og                  # render the newest effect into the Open Graph card
```

`--set` takes `--set=name=value`, one flag per control, and the name is a
`Params` member. Anything the harness does not recognise and you do not set
gets 1.

Both render scripts exit non-zero on failure: a shader that throws, an
asynchronous validation error off `gpu.onError`, or a frame that trips the
assertions in `scripts/lib/stats.mjs`, which is where a black frame and a
blown-out one both get caught. `ASSERT-FAIL` on stderr is the line to look for.

`npm run shots` captures the hero for every effect from a running dev server. It
picks effects by URL (`/<id>`), so it reaches every effect and stays correct when the
registry is reordered. It needs the `agent-browser` CLI on `PATH` and a dev
server on port 5177, and it says which one is missing rather than producing
blank PNGs. Pass ids to capture a subset:

```bash
npm run dev                 # in another shell, port 5177
npm run shots               # all of them
npm run shots ocean ink     # just these
```

`scripts/render.mjs` prints the mean and max luminance of every frame it writes.
That one number caught both things a thumbnail hides: a frame that is entirely
black, and one clipped to white. Flux Field came back at mean 234 of 255 on its
first run. The number is what told me the exposure was about ten times over
rather than merely hot, which turned the fix into arithmetic: the trail buffer
accumulates for `1 / (1 - decay)` frames, so per-particle energy has to scale
with `1 / count` or the same shader blows out the moment the population grows.

Two bugs came out of the same loop and would have been miserable to find by
eye. Particles spawned with `age = 0`, so the next dispatch reaped every one of
them before it drew. And the hex cell id, recovered as `p - local`, carried a
few ulps of per-pixel jitter, which put faint horizontal bands inside whichever
cells the scan sweep had lit. Building the id from the lattice index instead
makes it bit-identical across the cell.

One sharp edge worth knowing: `vgpu check` takes a single entry file and
silently ignores the rest, so the obvious `vgpu check src/**/*.wgsl` validates
exactly one shader and exits happy. `scripts/check-wgsl.sh` loops instead.

## Notes on the WGSL

Every single-pass shader declares a `Params` block that opens with the same
three members and then names its own controls, one `f32` each. That prefix is
what lets one adapter cover all of them, and the tail is what makes the knobs
per-effect. `src/shaders/ocean.wgsl` is the shape:

```wgsl
struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  swell: f32,
  wind: f32,
  sun: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
```

`res`, `mouse` and `time` are required; `npm run check:registry` fails the build
if one is missing, if a control key names no member, or if a member a control
names is not an `f32`.

`src/shaders/common.wgsl` holds helpers and nothing else. An imported WGSL
module may not declare `@group` or `@binding`, and vgpu's resolver rejects one
that does.

## Open Graph card

Every effect has its own social card. `npm run og` renders an effect headless
through Dawn at exactly 1200x630 and at its declared control defaults, lays the
wordmark, number, name and tagline over it, and screenshots that to
`public/og/<id>.jpg` with Playwright:

```bash
npm run og            # the newest registry entry
npm run og -- ink     # specific effects
npm run og -- --all   # every effect
```

Playwright is not a dependency; the script uses it when it can resolve it and
otherwise leaves `out/og-card-<id>.html` to screenshot by hand. On a machine
without a GPU, `npx vgpu install-software-renderer` once lets Dawn render on the
CPU.

The site is a single page app, but crawlers do not run it. So the `og` plugin in
`vite.config.ts` writes one HTML file per URL at build time: `/<id>` gets
that effect's title, description, canonical URL,
`og:url` and card, and Vercel serves them extensionless (`cleanUrls` in
`vercel.json`). `/` describes the site and carries the newest card. Card URLs
carry a content hash, so a re-rendered card is fetched fresh by link previews.
`check:registry` fails when any effect is missing its card.

The absolute URLs are built from `VERCEL_PROJECT_PRODUCTION_URL` on Vercel or
`SITE_URL` anywhere else. With neither they stay relative.

## Housekeeping

`.github/workflows/ci.yml` runs on every push to `main` and every pull request.
The `verify` job is the gate: `typecheck`, `check:registry`, `lint`, `build`. A
second job runs `check:wgsl`, but it is `continue-on-error` until it has been
seen green on a GPU-less Linux runner, because `vgpu check` may not find a Dawn
adapter there. It is proven on macOS and Metal, which is where I run it.

[fallow](https://www.npmjs.com/package/fallow) runs over this repo, and a
PreToolUse hook in `.claude/settings.json` gates `git commit` and `git push` on
`fallow audit`.

`@vgpu/wgsl-std` is in `ignoreDependencies` because it is imported only from
`.wgsl` files, which fallow does not parse.
