# Aurora Veil

- **The idea.** Northern lights from the shore of a frozen valley, with the whole sky lying in the lake.
- **In the first three seconds.** Still and cold: green curtains with violet tops fold slowly over a snow peak, and the water carries them upside down.
- **What the pointer does.** The sky answers you. Curtains brighten and gather where you point, the snow under them turns green, and a held press works them up into a storm.
- **Where a headline would sit.** The dark water in the lower left.
- **Its nearest neighbour.** Solstice, the other cold landscape. There you move the sun across a day; here it is night, and the light is in the air itself.
- **What could ruin it.** Auroras are a common wallpaper, so the curtains have to be true folds with rays in them, not smears, and the storm a brightening, not a wobble. Forty-four layers a pixel is the budget.

## Implementation

The curtains are not painted on the sky. Each pixel looks up through forty-four layers of it.

Seen from above an aurora is a few long folded lines with brighter posts along them. The shader keeps that map and, for each pixel, climbs through forty-four layers of high air, gathering the light of whatever curtain the ray is near at that height. That gives perspective for free: overhead you look along the rays and they converge, near the horizon they stand up. Colour follows real emission, oxygen green low down and magenta to violet above. No curtain is ever thinner than one step of the climb, and ordered jitter hides the rest. The mountains are a real height field, ridges that branch and sharpen toward the tops, with snow wherever the rock is not too steep to hold it, lit by a thin moon and the sky. The lake looks up through the same march with its rays bent by small ripples.

- pass 1 · 44-layer march through folded curtains, ray-marched snow range, spruce, lake reflection
- pass 2 · edge filter
