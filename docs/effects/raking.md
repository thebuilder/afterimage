# Raking Light

- **The idea.** A dry stone garden late in the day that you can rake yourself, in light low enough to show every line.
- **In the first three seconds.** Quiet and tactile: chalk-pale gravel in long furrows, split boulders in vivid moss, red leaves, and shade from a tree out of sight sliding over all of it.
- **What the pointer does.** Press and pull and seven teeth plough through the old lines, curving as your hand curves. It is the thing everyone wants to do in such a garden and never may.
- **Where a headline would sit.** The straight rows on the left, an even pale field with no stone in it. On a phone, the rows below the last stone.
- **Its nearest neighbour.** First Snow, which also keeps the marks you press into a surface. There you break fresh snow with a finger; here you replace one careful pattern with another, and the garden puts itself right when you leave.
- **What could ruin it.** Even rows can shimmer or read as stripes, so ridges waver, crumble and are built of single pebbles that fade before they are finer than a pixel. The stones are marched only where a ray comes near one.

## Implementation

Raking light is how conservators find hidden texture: a light skimming at a low angle turns heights too small to see into long shadows.

The bed is an rgba16float ping-pong texture laid over the visible ground: height, how freshly it was turned, and moss. The first frame fills it from a formula: rings are ridges of the distance to the stones, merged with a smooth minimum so neighbours share them, and straight rows stop just short of the last ring. A stroke is drawn by projecting each texel on the rake's path this frame and turning its sideways offset into teeth, with the head's direction blended from the last frame to this one so curves have no joints. In the picture the gravel is a plane nudged by its height; each pebble is a Voronoi cell with its own tilt, grey and dark gap, faded out by pixel footprint. Furrows shade each other in nine short steps, boulders in up to twenty-six. The boulders are ellipsoids cut by seven smooth planes each and roughened by value noise, with a ball round every one so a ray far from it takes one long step.

- cpu · rake head dragged on a short pole behind the pointer, slow low sun, the old pattern healed back after a rest
- fragment · gravel height, freshness and moss kept in a ping-pong texture; strokes drawn by their distance to the rake's path
- fragment · marched boulders with split faces, lichen and moss; furrow and stone shadows toward the sun; single pebbles; maple leaves
- fragment · edge filter
