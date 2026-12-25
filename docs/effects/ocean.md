# Deep Water

- **The idea.** An open sea at the very end of the day, with nothing in frame but water, cloud and a low sun.
- **In the first three seconds.** Calm and cinematic: a dark swell rolls toward you under clouds lit from below, and the sun lays a path of broken gold across it.
- **What the pointer does.** The pointer turns your head, so the sun's path swings across the water. Hold and the swell builds under you; let go and the sea lies down again.
- **Where a headline would sit.** The darker water in the lower left, and the quiet sky above the clouds.
- **Its nearest neighbour.** Lowlight Harbor, also a sea at dusk. That one is a small illustrated place in sixteen colours; this is a photographic sea with no subject but the water.
- **What could ruin it.** A sea with no subject can feel like stock footage, and too much Chop turns the sun's reflection into static, so waves smaller than a pixel are dropped before they can sparkle.

## Implementation

The shader solves where your view meets the waves.

Travelling sines, each shaped by exp(sin−1) so the crests sharpen and the troughs flatten, and each dragging the domain along its own direction so they never line up into a grid. The slope comes free with the height, because the derivative of that shape is just itself times a cosine. The ray walks down from the highest crest in short safe steps and then closes in with two Newton steps that use the slope; jumping straight to Newton overshoots at low angles and leaves lens-shaped swirls. Far out the sea is a flat plane with the same normals. Waves smaller than a pixel are dropped from the shape and kept as roughness, which spreads the sun's path and leans the far water toward higher sky, so the horizon neither sparkles nor breaks up.

- single pass · conservative walk plus slope-aware Newton solve, clouded procedural sky, sun path
