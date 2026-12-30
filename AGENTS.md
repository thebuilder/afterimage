# Agent rules

Rules whose violation is silent: the build stays green, the page still renders,
and the thing you changed quietly stops working. Read this before editing.

The README explains the architecture. This file is only the traps.

## Environment

- Node 22.18 or newer. The headless scripts import `.ts` files directly.
- Dev server is port 5177, `strictPort`. `scripts/shots.sh` and
  `.claude/launch.json` both hard-code it.
- `npm ci`, not `npm install`, when you are only running the checks.

## Styling

Tailwind v4 with our own small set of tokens in the `@theme` block of
`src/index.css`, plus a handful of `@utility` classes (`feed`, `legible`, `meta`,
`sheet`). There is no styled component library: dialogs are native
`<dialog>`, the Tune sliders are UI SDK's headless Slider
(`@ui-sdk/react`, pinned beta) styled here, icons are inline SVG. Prefer a
native element or a UI SDK behaviour over anything heavier.

On a feed screen only the effect's name sits on the picture, with the
`legible` text shadow and no gradient. Number, date, category and tagline live
in the Archive and behind Info; do not bring small type back over the frame,
it cannot be made readable on every effect without darkening the picture.

The interface is chrome over a picture. Anything added to the always-visible
layer costs screen the effect could have had, so new controls go behind Tune,
Info, Archive or About, not next to them. The scroll cue is the
exception, because nothing else says there is more below. It goes for good once
the feed has moved. Daniel turned down a pair of previous and next arrows.
Wrap a label that sits in a pill in `cap`, or it hangs off centre beside the icons.

Info is a small card with the `summary` and nothing else to read. It replaced a
full page of explanation per effect, which Daniel found too verbose to add
value. Do not grow it back: no extra sections, stages or technical notes.

## WGSL

- Always `npm run check:wgsl`. Never `vgpu check src/**/*.wgsl`: `vgpu check`
  takes one entry file, silently ignores the rest of the glob, validates the
  first shader and exits 0. `scripts/check-wgsl.sh` loops over all 27.
- An imported WGSL module may not declare `@group` or `@binding`. vgpu's
  resolver rejects one that does. `src/shaders/common.wgsl` is helpers only.
- Vertex inputs go in a struct (`fn vs_main(in: In)`), never as loose parameters.
  The build minifies parameter names and vgpu matches mesh attributes by name, so
  loose ones work headless and throw in the browser. Lattice shipped black that
  way; only `npm run check:browser -- <id>` sees it.
- Single-pass shaders declare `struct Params` opening with `res: vec2f`,
  `mouse: vec2f`, `time: f32`, then one `f32` per control key. Two optional
  members in between are filled by the adapter if declared: `hand: vec4f` (hover
  0..1, press 0..1, velocity) and `tap: vec4f` (place, seconds since the last
  press, count). `smooth: true` on the registry entry adds an edge filter.

## Adding an effect

The registry is in publish order. An effect's number is its position, and `/`
shows the last entry, so a new effect is always appended at the end, never
inserted. Every entry from No. 14 on is a daily drop and carries
`published: "YYYY-MM-DD"` on its own line directly under `name`; the parser in
`scripts/lib/registry.mjs` matches that exact shape, and `check:registry` fails
a missing, malformed or out-of-order date.

1. One entry at the end of `src/effects/index.ts`: unique kebab-case id, a `category`, 1 to
   3 controls, `techniques`, and a `source` path that exists on disk. `App.tsx`
   publishes `source` as a live GitHub link, so a wrong path ships a public 404.
2. For a single-pass effect, one `f32` in that shader's `Params` per control
   key. A control key with no matching member is a dead knob: the adapter falls
   back to the declared default and the slider does nothing.
3. A `summary` of two short sentences, at most 150 characters: what it is, then
   what your hand does to it. It is the only text a visitor gets, so plain
   words, no technique and no backstory.
4. The six answers from "Think first" below in `docs/effects/<id>.md`, in the
   same shape as the files there. Implementation notes can follow them if
   something is worth telling the next person. None of it ships to the site.
5. `npm run check:registry` enforces all of the above.
6. Add a row to the effects table in the README.

### Think first

Before writing any shader, answer six questions, a sentence or two each. If an
answer comes out vague, the idea is not ready; if they come out generic, pick a
different idea. A clever technique nobody would put on their homepage is a
demo, not a hero.

1. **What's the one-sentence idea?** If it can't be said simply, it isn't clear
   yet.
2. **What does it feel like in the first 3 seconds, before any interaction?**
   Most visitors never move the mouse, so the idle state is the effect.
3. **Why does the interaction matter?** The pointer should reveal or change
   something, not just follow the cursor.
4. **Where does the headline live?** Name the calm area that keeps text
   readable. The title and controls already sit in the lower left.
5. **What's it closest to in the archive, and how is it different?** Read every
   category and tagline in the registry first.
6. **What could ruin it?** Too slow on a laptop, too busy, or a gimmick that
   wears off after one visit. Then design against it.

The answers go in `docs/effects/<id>.md` and in the report on the drop, not on
the site.

The effect also has to stay fast: Ridgeline, Cumulus and Fractal Monolith were
removed for being too heavy, so prefer one cheap pass over an expensive look.

### Today's effect, start to finish

Daily drops go straight to `main`, no pull request, once every check below
passes.

```bash
git switch -c effect/<id> origin/main
# write docs/effects/<id>.md first (above)
# single pass: src/shaders/<id>.wgsl   multi-pass: src/effects/<id>/{*.wgsl,pipeline.ts}
# append the registry entry with published: "<today>"
npm run render -- <id> --t=1,4,9   # single pass; read the luminance numbers
npm run og                         # the newest effect's social card
npm run check:wgsl && npm run check:registry && npm run typecheck && npm run lint && npm run build
git push origin HEAD:main
```

The effect is a hero, not a demo reel: it has to read at full screen with the
title and controls over its lower left, respond to the pointer, and settle into
something worth leaving on with the UI hidden. One to three controls.

## three.js effects

A three.js scene is a module whose default export takes a canvas and resolves to
`{ prepare(width, height), render(inputs, width, height), dispose() }`; see
`src/effects/siesta/scene.ts`.
`threeEffect()` in `src/effects/three/bridge.ts` turns it into a hero effect: it
draws on a WebGL canvas that never enters the page and copies each frame into
the stage's WebGPU canvas, so pointer, fps cap, DPR cap and the Archive all
work unchanged. three.js loads on demand; keep the scene behind a dynamic
`import()` so it stays out of the main bundle.

- Building a scene must not freeze the page; see "Loading" below. Make the
  renderer with `openRenderer()`, put `await breathe()` between the steps of the
  build and inside its long loops, and list every pass in `prepare()` for
  `compileAhead()`.
- Write display-ready pixels: tone-map and sRGB-encode in the scene's last
  pass. The blit changes nothing.
- Register the scene path in `THREE_SCENES` in `scripts/lib/three-scenes.mjs`,
  or `npm run og` cannot draw its card. Its art runs in Chromium WebGL
  (SwiftShader), not Dawn, so Playwright is required.
- `npm run shot:three -- <id> --w=1440 --h=900 --t=6` writes a frame to `out/`
  for looking at headless. `--tilt=y0,y1` drags the pointer over the last second.
- A render-target texture cloned for its own `repeat` uploads nothing and
  samples black. Tile in the geometry's UVs instead.
- Keep the budget: draw the scene at about 2 megapixels and upscale in the
  final pass, render static shadow maps once (`shadowMap.autoUpdate = false`).

## Loading

The next screen is built while someone looks at this one, so whatever holds the
page or the GPU while loading shows up as a stutter in the wrong effect. All of
this looks right when it is broken; only `npm run check:browser` notices a shader
compiled in the middle of a frame, and nothing notices the rest.

- `useMounted` decides which screens hold an effect: the one in view, two ahead
  and one behind, so that a quick swipe finds the next ones ready. When those
  have drawn, the four after them are warmed: code fetched and, for vgpu
  effects, pipelines compiled, with no canvas yet. Four live screens is the
  most a phone's memory should be asked for.
- `breathe()` lets the page have a turn once a slice of work is used up. It costs
  nothing to call, so call it often. No single step should take over 20ms. Only
  one scene builds at a time, the one in view first. Any other `await` in a
  build goes through `meanwhile()`, or the scene loses its place in that order.
  A turn asked for by one screen is dropped when that screen goes, so work that
  is no one screen's, such as warming, asks with `ownTurn()`. Taken for another's
  it would never resume, and every screen after it stays a blur, with no error.
- The time a scene takes to build is what decides whether it is ready. Keep
  `create()` under about 300ms on a desktop. Sums that come out the same every
  time (noise fields, settled cloth, traced light) belong in a `*.bake.ts`
  module: import it with `?baked`, and the build runs it and ships the answer
  (`scripts/lib/bake.mjs`). It runs in node, so no DOM and no `breathe()`.
- Draw canvas 2D textures with `pen()`. On the GPU, thousands of strokes hold up
  the effect on screen.
- vgpu effects are rehearsed (`src/lib/rehearse.ts`): a stand-in plays three
  frames that draw nothing, so their pipelines compile off the page's thread.
  `create()` therefore runs twice and `render()` gets a frame with only `pass()`.
  Do not start sound or touch the page from either. A pass that first appears
  later than those three frames is compiled in the middle of a frame after all.
- WGSL is parsed by the build too (`reflectPlugin` in `vite.config.ts`), which
  hands vgpu the answer through `src/lib/reflect.ts`.
- The stage draws one effect per tick, so two on screen take turns.
- An `IntersectionObserver` calls a screen that only touches the edge of the view
  intersecting. Compare `intersectionRatio`, as `ShaderView` does, or the
  neighbours keep drawing at rest: they take turns with the one in view, which
  gets a third of the frames, and their sound plays on.
- A scene with sound turns itself down when it moves off: the stage gives it
  `volume: 0` once another screen is the active one. So let the volume govern
  everything heard, echoes too, and have it fade when frames stop, because the
  last frame may come before the volume does. See `rondo/sound.ts`.
- The blur shown until an effect has drawn is its Archive thumb. The built HTML
  carries the same one, so keep `index.html` and `Screen` in step.

## Scrolling

The feed must come to rest on a screen, and scroll snapping alone does not see to
it: a touch can stop a scripted scroll halfway, and a `touch: "drag"` effect keeps
the touches that would have moved it on. `src/lib/use-landing.ts` does the rest.

- `data-moving` on the feed means it is between screens. Until it lands, every
  canvas gives its touches back to the browser and drag effects ignore them.
- Scroll to a screen, never by a distance. `scrollBy` one screen from an offset
  lands on the same offset, every time, in a browser that does not snap it.
- `data-held` on the feed means fullscreen: it does not scroll, and every touch is
  a press on the effect from the first moment, flicks included. Real fullscreen
  is asked for except on iPhone and iPad (`src/lib/use-fullscreen.ts`).
- A touch the page keeps needs its `touchmove` prevented as well as
  `touch-action: none`. Otherwise Chrome takes a quick one for a flick and
  swallows the next tap on any button.
- On a drag effect `pressed` comes up to 100ms late, for the feed may want the
  touch, and knows one finger. Anything tapped like a key reads `fingers`.
- Time gestures by `event.timeStamp`. Handlers run late during a transition.

## The Archive

One WebGL2 canvas draws the whole wall (`src/archive/`), under a transparent
native scroller that holds the real links. Three things break quietly:

- `space.ts` and `place()` in `glsl.ts` are the same maths twice. Change one and
  the links drift off the pictures.
- Never mount or warm a live effect while someone browses. That was the lag in
  the version before this one. An effect mounts when its tile is chosen.
- The tile you came from shows the live canvas's own last frame (`photograph()`
  in `stage.ts`), so there is no picture to swap. That frame can only be read in
  the task that drew it, and the feed has to pause in the same task.
- The loop stops when nothing moves. Anything new that animates has to report
  itself as busy, or it freezes halfway.

## Verify in this order

```bash
npm run check:wgsl        # 27 shaders checked, 0 failing
npm run check:registry    # 73 effects checked, 0 problems
npm run typecheck
npm run lint
npm run build
npm run render            # GPU. Exits non-zero on ASSERT-FAIL
npm run render:multipass  # GPU. Same
npm run check:browser     # every effect in real Chromium WebGPU, about 3 minutes
```

The render scripts assert against black and blown-out frames and set a non-zero
exit code, so check the exit code, not just the log. Overriding a control is
`--set=name=value`, not `--set name=value`.

The browser is last, and only for what the headless path cannot show. Numbers
first: `scripts/render.mjs` prints mean and max luminance per frame, and that is
what catches an exposure that is ten times over rather than merely hot.

## Do not tidy

- `@vgpu/wgsl-std` sits in `ignoreDependencies` because it is imported only from
  `.wgsl` files, which fallow does not parse.

## Committing

A PreToolUse hook in `.claude/settings.json` runs
`.claude/hooks/fallow-gate.sh`, which gates `git commit` and `git push` on
`fallow audit`. A `fail` verdict blocks the command. Runtime errors fail open
with a stderr notice, so read stderr when a commit goes through unexpectedly
quietly.

## Open Graph card

Every effect has its own card at `public/og/<id>.jpg`, and every effect URL
gets its own HTML at build time (title, description, canonical, og:url, card),
so a shared link previews that effect. `/` carries the newest card. After adding
an effect, run `npm run og` (renders the newest) and commit
`public/og/<id>.jpg`; `check:registry` fails until you do.
Without a GPU, run `npx vgpu install-software-renderer` once first.
