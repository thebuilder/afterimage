# Tilt

- **The idea.** A pinball machine from a sunny milk bar, painted in fruit, and the flippers are yours.
- **In the first three seconds.** You lean over a glossy pink playfield. A steel ball flies round the arch, drops among three glowing slices of citrus and is knocked from one to the next, the lamps flash, and a flipper sends it back up. The machine plays itself until you do.
- **What the pointer does.** Press the left half for the left flipper, the right half for the right one. Two thumbs work both. It is up before your finger is, and the ball goes where a real one would. Pull the plunger to shoot. Shove the machine sideways to save a ball; shove it too hard and it does what it says on the glass.
- **Where a headline would sit.** At the lower left, on the side of the cabinet and the dark apron, where the ball never goes.
- **Its nearest neighbour.** Cat's Eye also has balls that roll on wood, but there you tilt a tray and watch. This is a game with a clock in it: aim, timing, something to hit, and a machine that hits back.
- **What could ruin it.** A flat board with circles on it. So everything on it is built: posts with rubbers, printed plastics on their pillars, wire guides, lamps under the wood, and lacquer deep enough to mirror it all. And a ball that feels like a balloon: so real sizes and real proportions, slowed down as a whole until an eye on a phone can follow, and a thousand steps a second.

## Notes

- `table.ts` is the only place with measurements, in centimetres. The physics, the meshes, the printing and the lamps all read it, so nothing can be hit that is not there. `play.ts` has no DOM or three.js in it: run it in node with a random player after any change to the layout, and look for a ball that gets out, rests for ever or trembles.
- A leg or a post drawn in `build.ts` that is not in `layout()` is a thing the ball rolls through. The legs of the wire ride stand on the lane guides for that reason.
- Lamplight is a small map of the table seen from above. Every material looks itself up in it, so a bumper that flashes lights its neighbours, the plastics and the ball for the price of one texture.
- Polished materials trace their reflection down to the printed field and the cabinet walls before they ask the environment map. The outside of the cabinet must not, or the playfield shows through it.
- A game is played for a few seconds while the scene is built, so the first frame has a score and a ball in motion.
- A tap goes from touch-down straight to the flipper through `inputs.fingers`, not `pressed`: that one waits a tenth of a second for a possible swipe and knows one finger only. However short the tap, the flipper makes its whole stroke (`STROKE`) and the plunger a whole shot (`SHOT`).
- `TEMPO` in `scene.ts` slows the game evenly, so every path and every shot stays as it was tested. Change that for a calmer or faster ball, not gravity or the kicks.
- The rails end level with the top of the flippers' round ends (`INLANE` works it out from `FLIP`), and rubber holds a ball only as hard as the ball presses on it. After touching either, let a ball go at rest along both rails: it has to reach the flipper's tip in under two seconds.
