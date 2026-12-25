# Quarter Turn

- **The idea.** A modernist toy floor you can rewrite one quarter turn at a time.
- **In the first three seconds.** Bold figures in warm sun, long window shadows across them, and every few seconds a ripple of blocks popping up, turning and dropping.
- **What the pointer does.** Each tap is one definite move with weight in it: up, round, down, a small bounce. Drag and you turn a stroke of them.
- **Where a headline would sit.** The blocks left as bare maple in the lower left, their figures inlaid wood on wood.
- **Its nearest neighbour.** Quasicrystal also turns tiles, as a field of light. These are single wooden blocks, moved by hand.
- **What could ruin it.** Colour everywhere would shout, so nearly half the blocks are bare and the palette is four paints. Each pixel tests nine blocks at most.

## Implementation

Lifting the block solves the geometry and makes the moment: only a raised block can turn, and only a raised block throws a shadow.

A block may only turn once it stands clear, so the turning spring is gated by height. Shadows read each raised neighbour's rotated square at three heights and soften with distance. Figure joints and grain fade as they approach a pixel, so the far rows stay calm.

- cpu · turn and height of 308 blocks on springs, taps, drags along the pointer's path, idle waves
- single pass · ray against the nine nearest blocks, soft shadows from raised ones, inlay joints, worn edges, wood and satin lacquer, window light; then an edge filter
