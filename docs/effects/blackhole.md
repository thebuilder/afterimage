# Event Horizon

- **The idea.** A black hole seen from just above its disk, close enough that gravity bends the far side of the disk up and over the shadow.
- **In the first three seconds.** Still and monumental: a black sphere ringed by streaming gas, with the stars of a galaxy smeared into arcs around it.
- **What the pointer does.** The pointer leans the camera, and the bent disk reshapes with it, which is what shows the image is light being pulled off course. A press feeds the hole: a cloud of gas spirals in, shears into an arc and flares at the edge.
- **Where a headline would sit.** The black sky either side of the disk and the lower left, where only faint stars sit.
- **Its nearest neighbour.** Perihelion, the other one ruled by gravity. There it throws comets you launch; here it bends the light you see by.
- **What could ruin it.** At 180 steps per pixel it is the heaviest single pass in the archive, so it draws at three quarters of the screen and upscales; the disk is soft enough that nobody sees the difference. The image is familiar from film, so it has to be exact to earn its place.

## Implementation

Every pixel traces its own path around the hole.

Each pixel launches a photon and steps it through the deflection term −1.5·h²·r̂/r⁵, with the specific angular momentum held constant. That single term is enough to produce the photon ring at 1.5 r_s and to lift the far side of the accretion disk up over the shadow. Hot gas stands a little above and below the sheet, gathered as the ray steps through it. Where a ray crosses the equatorial plane the march interpolates back to the exact crossing point, which keeps the disk edge clean. Gas closer in turns faster, which would wind any pattern up for ever, so two copies run on staggered clocks and each fades before it winds too tight, and any streak finer than a pixel fades to its average, because the lens squeezes the far images into a few pixels. The side turning toward the camera is brighter and bluer. The sky is sampled by the bent direction, so the galaxy behind smears into arcs.

- single pass · 180-step geodesic integration per pixel
