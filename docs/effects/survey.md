# Survey

- **The idea.** A survey map of a coast drawn live in contour lines, where your hand raises land out of the sea.
- **In the first three seconds.** Calm and cartographic: pale blue sea with fine water-lines on the left, a coast of brown contours and hill shading on the right, and the whole map slowly shifting as ridges creep and the shoreline redraws itself.
- **What the pointer does.** The pointer lifts the ground under it. Sweep over the sea and an island surfaces within a second, ringed by new contours and water-lines; draw a loop and you get an atoll with a lagoon. Left alone, what you raised slowly wears back into the sea.
- **Where a headline would sit.** The open sea on the left, pale blue with only faint water-lines and the graticule. On a phone the sea fills the bottom.
- **Its nearest neighbour.** Raking Light, the other landscape made of lines. There the lines are raked into stone and only show in low sun; here every line is a measured height, and you change the land itself rather than the light on it.
- **What could ruin it.** Contours of a coarse grid kink at every cell, so the raised land is read through a smooth cubic lookup. Lines must stay one pixel wide at any slope, so each is antialiased by its own screen derivative. It is five noise octaves a pixel and one small grid pass, so it stays cheap. A held pointer could build an endless spire, so lift falls off as the land gets high.

## Implementation

A contour is a line at every whole multiple of height over interval, and dividing the distance to the nearest one by its screen derivative turns any height field into crisp, evenly weighted map lines for free.

Height is the sum of a drifting terrain and a hand-raised layer. The terrain is five octaves of quintic value noise, each rotated and offset, and each drifting in its own direction at its own speed, so ridges creep and change shape; a linear tilt pushes the land to the right of wide screens and the top of narrow ones. The raised layer lives in an rgba16float ping-pong grid capped at 512 pixels on its long edge. Each frame it mixes toward the mean of its neighbours, decays exponentially, and gains a Gaussian mound along the segment the pointer covered, scaled by speed and by how far the spot still is from a cap. The present pass reads it with a four-tap cubic B-spline so its contours are smooth curves. Every line is the same function: the distance from height over spacing to the nearest whole number, divided by fwidth of that same quantity and pushed through a smoothstep, which keeps lines a fixed number of pixels wide whatever the slope. Contours use the interval, index contours five intervals, the coastline height itself, and water-lines the square root of depth, so they crowd the shore. Land takes pale hypsometric tints, green through tan to near white, and is shaded by its screen-space gradient against light from the upper left.

- cpu · pointer stroke, harder the faster it sweeps and never joined across touches; land tilt from aspect so the sea sits under the headline
- fragment · raised-land grid on a capped rgba16float ping-pong: slump toward neighbours, exponential wear, Gaussian lift along the stroke that saturates with height
- fragment · drifting five-octave terrain plus the raised land through a cubic B-spline lookup; hypsometric tints and hill shading; contours, index contours, coastline and depth-spaced water-lines, each antialiased by its own derivative; graticule and paper
