# Shepherd

- **The idea.** A small battered moon that keeps a gap open in the rings of a giant planet, and you can take it out of its orbit.
- **In the first three seconds.** A pastel giant fills the sky behind a tilted plain of bright ice that runs to the horizon. The moon rides in its gap, and the edges beside it have crumbled into blocks, with a slight swell where its pull goes by.
- **What the pointer does.** Take the moon anywhere and it ploughs. The ring breaks into loose blocks and floes that are pushed ahead, knocked aside and thrown up, come to rest in banks along the furrow, and are then carried off at the different speeds of the lanes. Leave it there and a new gap opens round the whole orbit while the old one heals.
- **Where a headline would sit.** On the open plain of the nearest ring at the lower left, fine lines and nothing else.
- **Its nearest neighbour.** Perihelion also has orbits, but as lines of light on black paper. This is sunlit ice, a surface with height and shadow, and it keeps what you did to it for a minute.
- **What could ruin it.** Flat stripes with a ball on top. So the ring has real relief that shades and shadows itself, loose boulders close by that move with it, and a planet with weather. And a wake that is only a lens round the pointer: so it is computed as moving ice, and drifts off by itself. Nor may the ring act like cloth or water when it is hit: the first version did, stretched and swung back, and Daniel saw it at once.

## Implementation

- `ice.ts` keeps, for every lane (radius) and place along it, how far the ice has been knocked off its lane, sideways and up, and how fast it swings back. Each step carries that along at the lane's own speed (`drift`). Nothing draws the scalloped waves: they come from lanes swinging in step and sliding past each other.
- That swing is only for a moon at rest, pulling on lanes nobody has touched. While the moon is on the move, and wherever it has been (`load.z`, how broken up the ice is), it is damped away. A hit does not bend the sheet: it cuts it (`load.x`), just as wide as the moon, and `blocks.ts` lets go the pieces.
- Those pieces have their own places and speeds. They bump to a stop when they lie low among the rest, fly further when thrown clear, and are pushed out of the moon, so it gathers a heap in front. None come out of the lane it has already swept.
- The ring is one sheet of lanes that the vertex shader puts where their ice has gone. Tracing it per pixel instead tore holes wherever a wave stood up.
- `tGone` is how far each lane has slid so far. The pieces of ice close by are looked up through it row by row, so they shear for ever without winding up. Within a row nothing may depend on how far it has slid, or the pieces lean over into streaks the longer one watches. The softer grain cross-fades between two sets for the same reason.
- `load.x` is what is left in a lane. Its edge is always broken up with noise before it is drawn; a clean edge reads as cut paper. Where it ends, lit pieces take over. They are drawn out away from the eye (`tall`), since seen this low a flat piece is a dash.
- Detail fades by the larger of the pixel's footprint across and along the lanes. Across alone goes to zero where a lane runs straight away from the eye, and that place sparkles.
- The weather is warped by the broad swells of the noise only (`textureLod`). With its fine grain in, the bands tear into flakes.
