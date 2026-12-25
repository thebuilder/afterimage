# Solstice

- **The idea.** A ring of standing stones on a snowy moor on the shortest day, where you drag the sun along its low winter arc until it sets through the great gate.
- **In the first three seconds.** A low gold sun over the snow, long blue shadows of the stones stretching toward you and creeping round, glints in the snow, flakes drifting, the sun slowly sinking toward the stone gate.
- **What the pointer does.** You hold the day: dragging moves the sun and every shadow sweeps across the snow like a sundial, and the reward is finding the moment the sun sits in the gate and its light runs down the ring toward you.
- **Where a headline would sit.** The snow in the lower left, a calm field of shadow and footprints in front of the ring.
- **Its nearest neighbour.** Daybreak is a dawn valley you steer a balloon over and Raking Light lets the pointer be the sun on a zen garden; Solstice scrubs time itself, on a real sun path, in a winter palette of snow and blue shadow.
- **What could ruin it.** Flat white snow, so it has blue sky shadows, wind-cut ridges, drifts, footprints and glints; stones that read as plastic pills, so they are split along flat planes, weathered and capped with snow; a washed-out milky look, so the sky keeps its blue above a narrow gold band; and cost, so there is one shadow map and the mist is lit at half the size.

## Implementation

The interaction is time, and a low winter sun makes time visible: every minute moves shadows tens of metres across the snow.

The shadow edge is as wide as the real sun would make it: the distance from the stone that casts it, found in the shadow map, sets how far the samples spread.

- start · a moor heightfield on a grid dense near the ring, a finer patch near the camera, sarsen stones cut on the CPU by splitting planes and then weathered, snow lying on every ledge, a gate with a lintel on the sunset line, bent dry grass and bare winter trees on the far hills
- cpu · the solar hour from the drag with momentum, then the sun's elevation and bearing from latitude and declination, its colour through the air it crosses, sky and snow bounce light and an exposure that opens as the light goes
- three.js · one sun shadow map read with a blur that widens with distance from the stone; snow with wind-cut ridges, drifts, footprints and glints; stones with grain, lichen and lodged snow; a sky with cirrus, birds, twilight, moon and stars that also colours the haze; light shafts walked through the ice mist at half size; flakes moved on the GPU
- post · bloom on the sun and glints, ACES tone mapping, vignette, sRGB and dither
