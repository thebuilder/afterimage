# Kintsugi

- **The idea.** A broken bowl you mend with liquid gold.
- **In the first three seconds.** A sea-green bowl fills the right of a red lacquer table, a window lying broken across its shards, and molten gold is already running out along the breaks that are still open.
- **What the pointer does.** Touch near any crack and gold pours from your fingertip and runs off along the network, into branches you cannot see until the gold finds them. Press and the bowl rocks under your hand while a glowing front of melt spreads through every seam and cools.
- **Where a headline would sit.** The bare red lacquer on the left, all the way down to the lower left.
- **Its nearest neighbour.** Ebru, the other craft you do with your hands on a surface. There every touch adds colour and moves the pattern; here the pattern is already in the clay, and the gold only finds it.
- **What could ruin it.** A plain Voronoi grid reads as tiles, so the pattern is warped and a third of its edges are left unbroken. Gold as a smooth tube reads as plastic, so the seams are low, uneven ridges with a burnished grain. Gold that only ever builds up would end the story, so it sinks back over a minute and leaves cracks to fill again.

## Implementation

Gold only has to move one texel at a time along a precomputed one-texel line, which turns a flowing liquid into a cheap max over eight neighbours.

Everything drawn on the bowl lives on its plan: direction round the bowl, and distance measured along the clay, with 1 at the rim. The fractures, the crazing, the glaze and the gold simulation all share those coordinates, so the network stays put while the bowl turns and rocks, and the grid never depends on the screen. The bowl is marched as a hollow ball cut open, with a foot. Light into the well is analytic: a ray toward the window is followed up to the level of the rim and tested against the opening, and the same test tells a reflection whether it sees the room or the other wall. On the CPU the pointer's ray is met with the same ball and turned back into plan coordinates. A press starts a front that grows from the hand; gold behind it is full and the last stretch glows. The table marches one reflected ray toward the bowl, so it stands on its own mirror image.

- fragment, once at the start · fracture mask on the bowl's flattened glaze: texels within about one texel of a warped Voronoi edge
- fragment × 3 · gold flow on a 640 px grid, rgba16float ping-pong: gold taken from the richest fracture neighbour minus a loss per texel, heat for fresh gold, pours from the pointer, a press and the bowl's own drip, slow fade
- fragment · bowl marched as a signed distance, run and pooled glaze, crazing, window reflection tilted per shard, gold ridge, molten heat; red lacquer with the bowl's soft shadow and marched reflection; filmic tonemap
- fragment · edge filter
