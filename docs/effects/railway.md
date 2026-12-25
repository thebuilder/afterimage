# Branch Line

- **The idea.** A model railway on a table: push the train by hand and choose its way home.
- **In the first three seconds.** A red steam train crosses a stone viaduct over a turquoise lake, steam drifting past a crag in low sun.
- **What the pointer does.** It is what everyone wants to do with a model railway. The train follows your hand and rolls on when you let go, and the line you tap decides where it goes next.
- **Where a headline would sit.** The dark wooden edge of the layout and the table in the lower left.
- **Its nearest neighbour.** Daybreak flies over a landscape and Topple sets off a chain. Here you handle a toy that keeps running, and pick its route.
- **What could ruin it.** Looking like plastic, so the stone, rock, steam and water are made to hold up close; cost, so everything that stands still is merged or instanced; and an oval that gets dull, so there are two ways round.

## Implementation

The railway is surveyed, not modelled. The land is a function, the track is a curve, and wherever the two disagree the code digs a cutting, raises a bank, builds a viaduct or bores a tunnel.

Pushing looks for the place on the track nearest your hand on the screen, a little way each side of where you took hold, so the train never jumps to the far side of the loop.

- start · three stretches of track laid as curves, the land cut and filled around them, then arches, a truss bridge, a village, a station and rooted trees placed where the ground allows
- each frame · the hand or the engine moves the train by distance along the rails; every car sits on its own two bogies, and points only change where no wheel stands
- lake · half-size planar reflection of the bridges, the crags and the sky, over a bed that sets the colour by depth
- steam · puffs on the beat of the wheels, lit from the sun's side, carried by a light wind
- post · depth of field, bloom, edge smoothing, ACES tone mapping, sRGB and dither
