# Mobile

- **The idea.** A painted steel mobile hanging in a white gallery, turning slowly in the air, with two spotlights drawing its moving shadows on the wall, and your hand stirs the air.
- **In the first three seconds.** Red, black, yellow and blue plates on fine black wire, already turning at different speeds, their crisp warm-lit shadows and faint cool second shadows sliding across the plaster.
- **What the pointer does.** A sweep of the pointer moves the air, so the plates near your hand swing away and the push travels up the chain; press a plate and drag to turn it, and on release the piece finds a new balance of shapes and shadows.
- **Where a headline would sit.** The left of a wide screen, where the wall falls out of the spotlight into soft blue grey, and the top of a tall one above the arms.
- **Its nearest neighbour.** Windwall, the other kinetic piece. That is a facade of fins moved by wind as one surface; this is a single sculpture of balanced arms in a room, where each part turns on its own and the shadows on the wall are half the picture.
- **What could ruin it.** Flat shapes can look like clip art, so the plates are dished sheet steel under brushed enamel with a cut edge and a drilled hole, fall dark when seen from behind, and throw two shadows with true penumbrae. Plates and wires are exact intersections with coverage from their neighbours' rays rather than extra samples, so it is one cheap pass at full pixel density. Nothing can collide, because each arm hangs below the plates above it.

## Implementation

A soft shadow from a round lamp needs no extra rays: where the shadow ray crosses a flat plate, the plate's outline distance against a penumbra of lamp radius times wall distance over lamp distance gives the edge.

Arms are 0.98 to 0.36 long; each lower arm hangs 2 b + 0.075 below the far end of the one above, so its plates clear the plate above it. The plates' masses are their half width times half height. Turning drag is 0.05 + 0.5 Air per second and the wire twists back with a torque of 0.004 I sin(phi - rest), which takes minutes. A press grabs the plate whose centre is within 1.1 of its half width, and drives its arm with a spring on the pointer's x. The warm lamp is 0.018 in radius at (-1.7, 2.7, 2.3), the cool one 0.1 at (1.6, 2.4, 3.0) at about a quarter of the brightness; the wall is 1.15 behind the piece.

- cpu · six arms balanced from the plates' areas, each with a heading, a turning speed and an inertia from the weights it carries; room air, the hand's air (pointer velocity, falling off with distance, scaled by how broadside a plate is, and passed up the chain at 0.35 per arm) and a hand on a plate turn them; the chain is laid out from the headings into 7 plates and 25 wires
- fragment · a rolled plaster wall and a waxed concrete floor that mirrors it, each lit by two spotlights with cones, looking back at both lamps past every plate (outline distance against a penumbra in the plate's plane) and every wire (thin occluder partial cover)
- fragment · plates as bent sheet steel with a real thickness on vertical planes, wires as round capsules with a turned eye at each end, each with coverage measured from the rays one pixel across and down, composited back to front over the room
