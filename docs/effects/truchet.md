# Truchet

- **The idea.** A neon maker's board: a maze of bent glass tube that nobody designed, with current running through it.
- **In the first three seconds.** Low and close over blackened steel: tubes glow blue, pink and orange, districts wake and rest, and pulses run off into the dark.
- **What the pointer does.** Your hand is a source. The gas near it burns brighter and the pulses show where the paths lead, and a press sends a ring of charge out through the whole maze.
- **Where a headline would sit.** The lower left, where the board is widest between the nearest tubes.
- **Its nearest neighbour.** Rondo, the other board of lights. There you switch single lamps on and off; here the light has to follow the pipe.
- **What could ruin it.** It is a pattern before it is a picture, so it needs the low camera, the real glass and the reflection to feel like a place.

## Implementation

Turn every tile the same way and the maze becomes a grid of circles.

Every tile picks one of two arc pairs from a hash. Every arc joins a side edge to a top or bottom one, so if even tiles run from side to top and odd ones from top to side, a pulse always enters the next tile at the beat it left the last, whatever the coins said. The tubes are marched as real round glass, but only inside the thin slab that holds them, so 26 steps are enough. The light on the steel is summed over the nearest eight arcs, each counted for the share of the line it covers, so two arcs that meet add up to one unbroken tube and no tile edge shows.

- pass 1 · marched slab of Truchet tubes, brushed steel floor, light summed along the arcs
- pass 2 · edge filter
