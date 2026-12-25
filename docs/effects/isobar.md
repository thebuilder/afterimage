# Isobar

- **The idea.** The Earth's weather as a satellite sees it and as a forecaster draws it, in one picture.
- **In the first three seconds.** The curve of the planet against black, white storms turning over a deep blue ocean, fine lines and wind streaks moving across them.
- **What the pointer does.** Your hand is a low. Isobars wrap round it, streaks speed up from white to gold to pink, and holding down winds the clouds in until the storm has an eye.
- **Where a headline would sit.** Open ocean under a broad high in the lower left, where the sky is clear.
- **Its nearest neighbour.** Perihelion, the other view from space. That is a sky of suns; this is home, with today's weather.
- **What could ruin it.** Clouds are the costly part, so they are drawn at two thirds size and lit from that texture. A chart over a photograph can get busy, so its lines are thin and fade toward the limb.

## Implementation

A storm needs no simulation: twist the noise more the closer it is to the centre and the clouds draw the spiral themselves.

Chart points lie on the globe by an equal-distance mapping that both the shader and the pointer invert exactly. Isobar distance is the fraction to the nearest contour over the gradient's length, so lines stay one pixel wide. Streaks are dots in a jittered grid read back along the local wind, in three staggered sets. Cloud tops are lit from the slope of their thickness and shaded by four taps toward the sun.

- once per size · Earth without weather: ocean, shelves, land, mountains, town lights, stars
- pass 1 · cloud deck at two thirds size, wound round every low, two half-cycles crossfaded
- pass 2 · cloud light and shadow, atmosphere, isobars, wind streaks, labels
