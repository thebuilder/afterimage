# Morning Glory

- **The idea.** A sunlit terracotta courtyard, and a climbing plant that grows wherever you draw.
- **In the first three seconds.** Hard morning sun on warm plaster, a deep square window full of sky, and a mass of heart-shaped leaves and blue trumpets spilling over the wall on the right. Shadows of leaves tremble on the plaster and a new shoot feels its way along.
- **What the pointer does.** Passing over the leaves rustles them. Press, and the nearest stem sends a shoot racing to your finger. Draw, and it follows, over corners and round the window, leaves opening behind it and buds unrolling into flowers. Hold still and it coils into a cluster.
- **Where a headline would sit.** On the bare sunlit wall at the lower left.
- **Its nearest neighbour.** Hanami has blossom on a tree that you blow on. This one is about growing: what you draw is alive, takes its time to open, and stays.
- **What could ruin it.** Leaves like stickers, all alike and floating off the wall. So each has a stalk on a stem that touches the plaster, veins, a fold, light coming through it, and a real shadow.

## Notes

- `court.ts` holds the courtyard once: as triangles, as a distance for the plant to cling to, and as the same distance in GLSL for the bounce light.
- A shoot (`grow.ts`) is a point that crawls over that distance. Every 38 mm it writes a piece of stem, a leaf, sometimes a flower, with the moment it was born. Nothing is touched again: opening, wind, rustling, withering and falling are all worked out from that moment in `plant.ts`.
- The last bit of a shoot must be written when it stops, and side shoots start at a written node, or the next one starts in the air.
- A shoot is only let go when nothing grows from it. Places still falling count as free, or a quick hand strips the wall.
- Flowers are drawn 5 cm nearer than they are, so leaves do not cut through them.
- The walls are lit by textures made once per picture size. At an edge each surface looks for its own texel, or edges come out as steps.
