# Shepherd

- **The idea.** A small battered moon that keeps a gap open in the rings of a giant planet, and you can take it out of its orbit.
- **In the first three seconds.** A pastel giant fills the sky behind a tilted plain of bright ice that runs to the horizon. The moon rides in its gap, and the edges it has passed roll away from it in scalloped waves tall enough to throw shadows.
- **What the pointer does.** Take the moon anywhere and it ploughs. The ice is flung aside, piles up, rises and rings like a bell, then the difference in speed between inner and outer lanes shears the wake into long waves. Leave it there and a new gap opens round the whole orbit while the old one heals.
- **Where a headline would sit.** On the open plain of the nearest ring at the lower left, fine lines and nothing else.
- **Its nearest neighbour.** Perihelion also has orbits, but as lines of light on black paper. This is sunlit ice, a surface with height and shadow, and it keeps what you did to it for a minute.
- **What could ruin it.** Flat stripes with a ball on top. So the ring has real relief that shades and shadows itself, loose boulders close by that move with it, and a planet with weather. And a wake that is only a lens round the pointer: so it is computed as moving ice, and drifts off by itself.

## Implementation

- `ice.ts` keeps, for every lane (radius) and place along it, how far the ice has been knocked off its lane, sideways and up, and how fast it swings back. Each step carries that along at the lane's own speed (`drift`). Nothing draws the scalloped waves: they come from lanes swinging in step and sliding past each other.
- The ring is one sheet of lanes that the vertex shader puts where their ice has gone. Tracing it per pixel instead tore holes wherever a wave stood up.
- `tGone` is how far each lane has slid so far. The pieces of ice close by are looked up through it row by row, so they shear for ever without winding up. The softer grain cross-fades between two sets for the same reason.
- `load.x` is what is left in a lane. Its edge is always broken up with noise before it is drawn; a clean edge reads as cut paper.
- Detail fades by the larger of the pixel's footprint across and along the lanes. Across alone goes to zero where a lane runs straight away from the eye, and that place sparkles.
- The weather is warped by the broad swells of the noise only (`textureLod`). With its fine grain in, the bands tear into flakes.
