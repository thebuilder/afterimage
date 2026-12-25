# Swell

- **The idea.** A 1960s op art print that turns out to be alive.
- **In the first three seconds.** Hard black and white bent by slow folds, with two big jewel-coloured spheres straining up through it.
- **What the pointer does.** The sheet bulges to your hand, wobbles when you flick it and swells harder while you press.
- **Where a headline would sit.** The folds of plain chequer in the lower left; the name sits over them with a dark shadow of its own.
- **Its nearest neighbour.** Quasicrystal, the other tiling. That one is flat and flips; this one stretches.
- **What could ruin it.** High contrast tires the eye, so the white is a soft grey and the light falls off. Squares crowded at a rim could flicker, so every edge is filtered at the size of a pixel.

## Implementation

A lens that slows down toward its foot bends a grid without ever tearing it, and the eye reads the crowding as a sphere.

The pull toward a crown is 1 - 0.6 w (1 - r²)², which keeps the warp monotone. The folds carry the print by their slope, so squares narrow on the far side of a fold. Dot exponent goes from 7 to 2 with height. The normal comes from the height itself, and the lamp is marched nine steps across it.

- cpu · five swellings on springs, one of them under the hand
- single pass · folds and lens warps of the board, superellipse dots, height-field light with marched shadow, studio reflection
