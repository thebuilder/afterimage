# Whirl

- **The idea.** A kinetic sculpture in a photo studio that you spin with a flick, and it flares out with the speed you give it.
- **In the first three seconds.** A bright coral studio sweep with a tall spiral of glossy white, pink, blue and lime spheres on steel arms turning slowly on a pale plinth, brass beads up the middle, a soft shadow behind, and every so often it gives itself a push and fans out.
- **What the pointer does.** Momentum and gesture speed: how hard you flick decides how fast it turns and how wide it flares, and the spin carries on after you let go, so the result is in the gesture, not in where the pointer is.
- **Where a headline would sit.** The sculpture stands right of centre on a wide screen and high on a tall one, so the lower left is plain coral sweep.
- **Its nearest neighbour.** Cradle is also glossy balls, but in a dark desk scene you grab one at a time. Mobile turns in moving air. Whirl is a bright studio shot driven by the speed of your flick.
- **What could ruin it.** Too heavy, so spheres are hit analytically, the floor shadow work is skipped away from the sculpture, and each pixel casts one ray and one bounce. Nausea at speed, so the spin is capped and flare and lean are eased on springs.

## Implementation

Forty-eight exact spheres are cheaper to ray trace than one marched shape, cheap enough that every one can mirror all the others.

Spheres shrink from 0.116 to 0.056 up the mast and sit about 0.6 radians apart, flaring by up to 0.48 at the top at full speed. The arms are thinner than a pixel can trace, so each is measured against the ray and blended by coverage. Spin is capped at 16 radians per second and friction has a three second time constant. The penumbra widens with distance from each sphere.

- cpu · angular speed with friction, a motor and idle pushes, the hand's flick as spin, flare from speed, top lag and lean on springs from acceleration, and the centres of 32 spheres on the spiral and 16 beads on the mast
- fragment · a seamless coloured sweep, one ray tested against every sphere and the plinth, soft penumbra shadows and occlusion, lacquer with depth under a clear coat, brass, one mirror bounce into the set and its lamps, steel arms laid over by pixel coverage; then an edge filter
