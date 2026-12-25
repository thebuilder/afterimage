# Slow Pour

- **The idea.** You hold a dipper of honey over warm waffles, and it pours like the real thing.
- **In the first three seconds.** Leaf shadows stir on a pink linen cloth, honey glows in the pockets of a waffle, and a thin gold thread drizzles on from above.
- **What the pointer does.** Everyone knows how honey should move, so you want to play with it: draw a line, fill a pocket, tip it over the edge. What you pour stays, and goes on flowing after you let go.
- **Where a headline would sit.** The shaded linen in the lower left, plain cloth in front of the plate.
- **Its nearest neighbour.** Ebru drops paint on water and Behind the Falls parts falling water. Here you add a thick liquid to a real place, and the shape of the place decides where it goes.
- **What could ruin it.** Honey that looks like plastic, so its colour comes from its depth and it bends what lies under it; honey that runs like water, so its speed falls away steeply as it thins; and cost, so the table is worked out once and the honey runs on a 640 square grid.

## Implementation

Breakfast is a height field. With waffles, plate and honey in the same map, one small flow rule gives filling, spilling and dripping, and one ray march draws it all.

On a steep wall the film has to be measured across the wall and not straight down, or honey falls off the side like water.

- start · the waffles, plate and cloth as a 2048 square height map with slope and openness to the sky, and the path of every drip down the crust
- sim · honey depth on a 640 square grid, 240 steps a second: each cell passes honey downhill at a rate that grows with the cube of its depth, to near and farther neighbours in turn; then its slope and the sun that reaches it
- three.js · a ray march of the height field with refraction, absorption by depth and reflections of the room; berries, cup and dipper as meshes; the thread rebuilt each frame from where your hand has been
- post · depth of field, edge smoothing, bloom, ACES tone mapping, sRGB and dither
