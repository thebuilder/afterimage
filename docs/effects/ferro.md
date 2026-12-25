# Ferro

- **The idea.** A pool of black ferrofluid on yellow lacquer that bristles into a crown of spikes wherever you hold the magnet.
- **In the first three seconds.** A hard, saturated yellow with one mirror-black pool on it, its crown of needles slowly wandering as an unseen magnet circles underneath.
- **What the pointer does.** The pointer is the magnet. Spikes rise only where you hold it, and a quick move pulls the crown away so the pool stretches out after it, smooth and spikeless, until it catches up.
- **Where a headline would sit.** The bare yellow lacquer on the left. The pool lives right of centre and never leaves the table.
- **Its nearest neighbour.** Liquid Chrome, the other glossy liquid. Chrome is molten forms merging under hard light; this is a single pool that answers a field, with a structure, the spike lattice, that only appears under force.
- **What could ruin it.** Marching a height field could be slow, so only pixels whose ray can meet the pool march at all. Mirror-bright needles alias badly, so those pixels take two looks and average them the way the eye would. A black blob could be dull, so the ground is the loudest colour in the set.

## Implementation

Ferrofluid only grows spikes above a critical field strength, so a soft threshold on the field at each spike's foot is enough to make them appear and vanish convincingly.

The pool is a signed distance: a wobbling disc at the spring-driven pool centre, smoothly unioned with a tapered capsule out to the magnet, so a fast move stretches it into an arm. Height is a rounded lip at the edge plus a low dome, a heap under the magnet and the spikes: a concave cone on every cell of a hexagonal lattice, scaled by a smoothstep of the field at the cell's foot and sheared outward along the field. The camera is orthographic and tilted, so each pixel's ray is a straight line from the top of the scene to the floor; it steps down that line and bisects the crossing. Pixels that can meet the fluid take two jittered rays, each compressed by its own brightness before averaging, so one hot glint cannot win a pixel and the needle tips stay clean. Where the surface turns quickly the reflection is blurred by how far the normals spread. The lacquer carries a tight contact shade, a wide warm one, and a dark mirror image of the pool under its clear coat. On narrow screens the camera pulls back so the pool still fits.

- cpu · magnet follows the pointer or an idle loop; pool centre chases it on a damped spring
- fragment · tilted long-lens camera, 96-step height-field march with bisection, smooth-union pool and arm, hexagonal spike lattice gated and leaned by the field, two tone-averaged samples on the fluid only, an edge filter, studio reflection with Fresnel, clear-coated lacquer with the pool's shade and mirror image
