# Chladni

- **The idea.** A plate of blued steel ringing on one brass screw, with white sand running off the moving parts and gathering on the still lines into the note's Chladni figure.
- **In the first three seconds.** Peacock steel floating over an apricot studio sweep. The sand starts evenly dusted, and within two seconds it visibly crawls into a crisp, symmetric figure.
- **What the pointer does.** Moving across the screen tunes the plate, so you play an instrument by sight: between resonances the sand only shivers, and landing on one makes it race into a new figure. A press knocks on the steel, and a ring of sand jumps away from your finger.
- **Where a headline would sit.** The bare paper sweep on the left. The plate floats right of centre.
- **Its nearest neighbour.** Membrane, the other pattern that grows. Membrane is chemistry spreading on its own; here every grain is pushed by a physical standing wave, the figure is exact and symmetric, and it changes the moment you change the note.
- **What could ruin it.** A crossfade between pictures would read as fake, so the sand is a real simulation that never loses a grain. A flat plate seen from above looks like a diagram, so it is a slab in a lit room with heaps that throw shade. Half floats leak sand on deep piles, so the state is full precision.

## Implementation

Sand on a vibrating plate drifts down the gradient of the squared amplitude, so moving density along that gradient, conservatively, draws an exact Chladni figure without tracking a single particle.

A free square plate clamped at its centre rings in modes cos(nπx)cos(mπy) ± cos(mπx)cos(nπy); the plate walks a list of ten of them, and resonance strength falls smoothly to nothing halfway between two. The sand is a density on a 512 by 512 grid. Each step moves it across every cell face with an upwind flux driven by minus the gradient of the squared amplitude, and adds scattering whose strength grows with the local motion plus a little that grows with pile depth, so heaps slump along their line. Because every face's flow leaves one cell and enters its neighbour, no sand is ever lost; the grid is r32float, since half floats round away the trickle arriving at a deep pile. In the present pass every pixel's ray meets the plate's level directly, with the slab's rolled edge found by sliding its outline down along the ray. The slope of the standing wave tilts the normal, slowed to a visible breath as if under a strobe. Sand is three layers of round grains on tilted grids, closing up into heaps whose height comes from the density and which step toward the window to find their own shade. Loose grains over moving patches fly short arcs, each launched as hard as the plate moves under it.

- cpu · note follows the pointer across the screen, or walks the resonances on its own; resonance strength falls off between whole notes; a press becomes a knock on the plate
- fragment × 4 · finite-volume sand step on a 512² grid: upwind drift toward the nodal lines, scattering that grows with the plate's motion, and an outward push behind a knock, ping-ponged in r32float
- fragment · perspective plate with temper colours and a softbox in its polish, bent by the standing wave; three layers of hashed grains, heaps with relief and cast shade, grains in flight, brass screw, soft shadow on the paper
