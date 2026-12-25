# Lido

- **The idea.** The edge of a sunlit lido with a rubber ring adrift, where your fingertip trails through the water and the light on the floor follows.
- **In the first three seconds.** Summer at once: warm stone with a palm's shadow on it, water the colour of a postcard, threads of light sliding over the tiles, and a red and white ring turning slowly.
- **What the pointer does.** The pointer is a fingertip in the water. Drag it and a wake opens behind you, the light on the floor gathers and breaks, the lane line sways, the ripples come back off the wall and the ring drifts off on them.
- **Where a headline would sit.** The stone deck on the left, warm and nearly flat, where dark or white type reads cleanly. On a phone the deck runs along the bottom.
- **Its nearest neighbour.** Ocean, the other water. Ocean looks across open sea at the sunset; here you look down through clear water at the light it throws.
- **What could ruin it.** Tracing light through water sounds heavy, so it is gathered on a 512 grid over a small neighbourhood only. A pattern of light that repeats gives the trick away, so it comes from the waves themselves and never does.

## Implementation

Caustics need no pattern: move each bit of light by the slope of the water above it, add up where it lands, and the threads on a pool floor draw themselves.

The water is a nine metre square of heights in centimetres in an rgba16float ping-pong buffer, stepped twice a frame with a little viscosity to calm grid-scale chatter. A second pass adds eleven sine waves whose crests wander and stores the slope. A third walks the 11 by 11 slopes round each texel, moves each by slope times depth and sums a small Gaussian where it lands, which conserves light, so bright threads always have dimmer water beside them; very steep slopes saturate so they never throw light out of reach. The final pass refracts the view, meets the wall under the coping or the floor, and looks the light up where the sun's own refracted ray came through the surface, with the red, green and blue lookups a few millimetres apart. The ring is a torus marched above and below the waterline, and its shade falls on the floor along the same bent rays. Tile joints fade by pixel footprint before they can shimmer.

- cpu · fingertip stroke cast onto the water, idle drops, the ring's drift, spin and bob
- fragment × 2 · wave equation on a 512 ping-pong grid, reflected at the wall and swallowed at the open edges
- fragment · slopes of the ripples plus eleven wandering wind waves
- fragment · light gathered on the floor from 121 neighbouring slopes
- fragment · refracted walls and floor in mosaic, absorption, sky and sun on the surface, marched rubber ring, limestone deck under a palm's shadow
