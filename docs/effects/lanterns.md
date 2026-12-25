# Lantern Night

- **The idea.** A lake festival at dusk: hundreds of paper lanterns leaving the water, and you are the air that carries them.
- **In the first three seconds.** Afterglow behind three ranges of hills, a drift of tiny lights streaming up from the far shore, big paper lanterns glowing close by, all of it doubled in the lake.
- **What the pointer does.** Move and the lanterns near your hand go with you, leaning into it. Press and one lights under your finger and climbs away; hold for a stream of them.
- **Where a headline would sit.** The dark near water in the lower left, where only thin reflections reach.
- **Its nearest neighbour.** Vigil, the other flame, is one candle indoors. This is a whole sky of them over open water.
- **What could ruin it.** Hundreds of lights turn to noise if they are spread evenly, so they gather into drifts. Each near lantern is skipped outside a small box round it, and resolution is capped.

## Implementation

A crowd needs only a few individuals: 44 real lanterns in front of a drifting field of sparks reads as thousands.

A lantern is a barrel profile whose light falls with the square of the distance to the flame, tinted along that falloff, with seams at even angles round the body. The far field is three layers of cells whose fill follows a slow noise, so lanterns travel in groups. The lake reads the sky at the mirrored height, displaced mostly vertically by two scales of ripple packed closer toward the shore, twice per pixel; each near lantern is mirrored about the water directly under it.

- cpu · up to 44 lanterns: rise, sway, lean, drift, pointer air and releases, sorted far to near
- single pass · afterglow sky with lit cloud bars, three ranges with mist, hashed drifts of far lanterns, near lanterns lit from the flame, all of it read again through the ripples of the lake
