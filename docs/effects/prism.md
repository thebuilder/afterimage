# Prism

- **The idea.** A handful of cut dichroic glass laid out on a white table in low sun.
- **In the first three seconds.** Bright and crisp: clean white, long coloured shadows, and stones full of light, violet in one facet and gold in the next.
- **What the pointer does.** The stones tip toward your hand and shuffle aside, and every facet changes colour with the angle. A press shoves them outward in a ring.
- **Where a headline would sit.** The lower left, where fewer stones lie and the table is nearly bare.
- **Its nearest neighbour.** Lancet, the other coloured glass. Lancet is a dark nave with the sun behind a window; this is loose glass in daylight, close enough to pick up.
- **What could ruin it.** A mosaic can read as wallpaper, so the pieces have gaps, thickness and shadows, and thin out where the title sits. The light is followed for five bounces at most, against a dozen planes.

## Implementation

Nothing inside a stone is painted. It is the table and the room, seen round four corners.

Each stone is a Voronoi cell, and its edge is the true bisector between two middles, found with a second search round the nearest one; the usual difference of distances gives edges that swell and pinch. That border gives each piece its walls; a bevel above each wall, three facets on top and four below close it into a convex solid. A ray refracts in at the top and is followed from plane to plane, reflecting wherever it meets the inside of a face too flatly to leave, once for each of six colours with its own refractive index. Where it comes out it finds the table or the studio above. Half the stones are clear, the rest carry a film whose colour depends on angle, and the shadow on the table takes the colour the film lets through.

The layout drifts slowly past the bare corner, so stones there have to come and go. Each one is its whole self at a smaller size, down to nothing over some seconds. Nothing may switch on or off in a single frame: a press starts from zero, the press before it is eased out, and neighbours too far away to matter have their walls moved outward before they are dropped.

- pass 1 · Voronoi stones as convex solids, six colours traced through up to five bounces, dichroic film, coloured shadows
- pass 2 · edge filter
