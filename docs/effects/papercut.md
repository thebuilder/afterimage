# Papercut

- **The idea.** A paper relief map deep enough to lean into.
- **In the first three seconds.** Bands of navy, teal, sand and coral folding round each other, with real depth in every edge.
- **What the pointer does.** Move and the sheets slide over each other as if you had moved your head. Press and a hill climbs out through them, sheet by sheet.
- **Where a headline would sit.** The deep navy valley in the lower left.
- **Its nearest neighbour.** Découpé, also cut paper. That is loose shapes you arrange; this is one landscape you look down into.
- **What could ruin it.** Without depth it is only a contour map, so shadows are cast by height, not drawn as outlines. It is one pass with a handful of landscape reads.

## Implementation

A shadow that knows how many sheets it falls is what turns a contour plot into a paper relief.

The sheet over a pixel is found from one landscape sample and its slope, shifted by sheet number times tilt. Each of the five sheets above is then read at its own distance toward the lamp and softened with height. Card tooth fades out below a pixel.

- cpu · viewpoint and hill on springs, light direction
- single pass · landscape and slope, top sheet by walking down the stack, five height-offset shadow reads, card surface and cut edge
