# Vanishing Point

- **The idea.** Walking through an endless painted building, always about to see the next room.
- **In the first three seconds.** Warm walls in coral, ochre and blue, a small bright way out far ahead, and its reflection leading you to it.
- **What the pointer does.** Hold and you surge forward; let go and you drift. You look round a corner by moving your hand.
- **Where a headline would sit.** The near wall and water in the lower left, broad and calm.
- **Its nearest neighbour.** Wind Tunnel, also a rush forward, is all speed and no place. Here every frame could be a photograph.
- **What could ruin it.** Fast corridors make people queasy, so banking is gentle and speed comes only while you hold. It is one walk through at most 28 walls.

## Implementation

Light that has to come through the same doors as you do shows the depth better than any fog.

A wall is two parallel planes joined by its reveal, all from one distance field that blends neighbouring polygons. The sun test steps back through up to four openings along the light. Ripples on the pool tilt the bounced ray, more in the distance.

- cpu · travel, speed, steering and bank on springs, wall offsets along a winding path
- single pass · walk the walls near to far, one bounce off the pool, sun tested back through the openings, plaster and paint; then an edge filter
