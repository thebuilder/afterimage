# Lattice

- **The idea.** A white ceramic ball made of loose tiles, with something molten inside it.
- **In the first three seconds.** Sculptural and calm: a glazed shell turns slowly against grey plaster, breathing in continents, with ember light leaking through the seams.
- **What the pointer does.** You pry it open. Plates facing your hand slide out, twist and show the fire under them, each by its own amount, and a press rolls a wave of them right round the ball.
- **Where a headline would sit.** The bare plaster to the left of the ball, all the way down to the lower left.
- **Its nearest neighbour.** Whirl, the other studio object. Whirl is glossy candy you flick to spin; this is matt ceramic you prise apart.
- **What could ruin it.** A ball on a plain ground is a familiar composition, so the material has to hold up close: bevels, cut sides, cast shadows and the heat between plates are all there for that.

## Implementation

Real geometry: every plate is its own prism of seven triangles, moved whole in the vertex stage.

An icosahedron is split three times and every triangle becomes a loose prism: a top face and three cut sides that reach down to the core. The vertex stage moves whole prisms, from noise sampled at a rounded position so that neighbours move in continents, from the angle to the pointer, and from the time since the last press. The same function places the plates for the camera and for the light, so the shadow map always matches. The fragment stage takes its normal from how position changes across the pixel quad, which keeps the facets flat, adds a bevel near the edges, and warms the cut sides with depth. A surface has no depth attachment, so all of it is drawn offscreen and set into the plaster scene in a last pass.

- pass 1 · the shell from the light's side, into a 1024² distance map
- pass 2 · core and shell into an multisampled colour + depth target
- pass 3 · the fire alone at a quarter of the size
- pass 4 · plaster wall, cast shadow, spilled light
