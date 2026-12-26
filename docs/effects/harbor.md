# Lowlight Harbor

- **The idea.** A pixel-art harbour town at dusk, where a lighthouse sweeps the evening and the sea mirrors every pixel of it.
- **In the first three seconds.** Still and nostalgic: lit windows under a big moon, boats nodding at the quay, long clouds with the last light on their bellies and two beams turning on their own.
- **What the pointer does.** The water answers where you touch it: rings run out under the pointer, a tap drops a stone and breaks the reflections up, and a tap on the sky sends a shooting star from that spot.
- **Where a headline would sit.** The dark open water in the lower left, below the lighthouse, where only short dashes of swell move.
- **Its nearest neighbour.** Deep Water, also a dusk sea. That one is a photoreal ocean; this is a small illustrated place with people in it, drawn in sixteen colours.
- **What could ruin it.** Pixel art can read as a retro gimmick, so the scene has real light: roofs, ridges and the tower all turn a lit side to the moon. Too fine a Resolution loses the chunky charm. It is one cheap pass, so speed is not the worry.

## Implementation

Swapping a palette by slot number recolours the whole scene the way old consoles did, without redrawing anything.

Every fragment is snapped to its art-pixel cell first, so the whole scene evaluates once per cell and edges stay hard at any screen size. Houses are cells along the quay: a hash decides each one's width, height, gable or eaves, chimney and which windows are lit, and a slow clock re-rolls one now and then. Mountain flanks compare the ridge height on either side of a point, further apart the deeper it lies, which reads as gullies and gives each spur a side for the moon. The water evaluates the scene a second time at the mirrored point, with a per-row offset, squashed ripple rings and short dashes of swell. Colour is computed loosely, then a 4x4 Bayer threshold is added and the result matched to the nearest of sixteen Dusk slots; the output is that slot's colour in whichever palette is selected, so Frost and Ember are pure lookups.

Nothing shifts with the pointer. Layers that slide on this coarse grid either crawl, as every window and roof edge is redrawn at each step, or jump a whole art pixel at a time. Neither reads as depth.

- single pass · procedural town, mountains and sky at art-pixel resolution, mirrored water, ripple rings, Bayer dither, indexed palette
