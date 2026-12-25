# Lathe

- **The idea.** Glassblowing you can do with one finger.
- **In the first three seconds.** A striped glass vessel turning slowly in teal light, bright edges, gold threads crossing behind white ones.
- **What the pointer does.** Draw a waist, a lip or a belly and the glass follows at once, glowing under the flame. The shape you leave is the shape it keeps.
- **Where a headline would sit.** The dark sweep in the lower left, clear of the chuck.
- **Its nearest neighbour.** Kintsugi, the other vessel, is mended by itself. This one is made by you.
- **What could ruin it.** Glass drawn in outline looks like a wireframe, so every wall refracts, tints and mirrors hard-edged lamps. The ray crosses it at most four times.

## Implementation

A solid of revolution needs only its outline, and an outline is something anyone can draw.

The view is orthographic, so the silhouette on screen is exactly the profile drawn. Crossings are found by stepping the radius against the profile and halving. Canes are lines in the unrolled wall, twisted by height, white one way and gold the other, the old Venetian reticello, with a bubble caught in each mesh.

- cpu · 32 radii on springs, heat that cools, torch under the pointer, idle vessels
- single pass · orthographic ray through the open surface of revolution, up to four crossings with crossed canes, bubbles, tint and studio reflection, a rolled lip, ceramic foot plate, chuck, torch; then an edge filter
