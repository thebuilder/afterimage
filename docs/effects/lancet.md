# Lancet

- **The idea.** A dark chapel at the moment the sun finds the window.
- **In the first three seconds.** Deep blue and ruby glass blazing in a dark wall, and a long pool of the same colours lying over a chequered floor.
- **What the pointer does.** The pointer is the sun: the picture on the floor slides, stretches and climbs the pillar. Hold and the clouds part and the whole room lifts.
- **Where a headline would sit.** The dark floor in the lower left, away from the coloured light.
- **Its nearest neighbour.** Prism, also coloured light thrown by glass. That is a study on a white table; this is a place.
- **What could ruin it.** Beams through dust are costly, so the air is sampled a few jittered times. Too much haze would grey the room, so it stays thin.

## Implementation

Floor, pillar and dust need no light of their own: from each point, ask which piece of glass stands between it and the sun.

The glass is a function of a point on the window plane, so the projection is that function read where the ray to the sun crosses it, blurred with distance by the size of the sun. The chequer is a product of clamped triangle waves, wide by the pixel's footprint, which stays clean to the horizon. Shafts and arches get their round normals from the slope of a distance field.

- cpu · sun on springs, clouds from slow waves, parting while held
- the light through the glass drawn once at four softnesses · chapel wall with mouldings, stained glass, projected colour on floor and pillar, dust beams, satin marble; then an edge filter
