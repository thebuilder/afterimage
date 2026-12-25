# Quasicrystal

- **The idea.** A Penrose tiling in glazed rhombs that never repeats, and your hand slides the hidden grid behind it so tiles turn over in waves while it stays perfect.
- **In the first three seconds.** A crisp, colourful ten-pointed star of tiles on the right of the screen fading into cream relief, and within a second a soft ring sets off near the star and runs across the floor, turning tiles over in gold as it passes, then again every few seconds.
- **What the pointer does.** Under the hand a patch of tiles wakes in colour and churns, turning over as you move and settling back behind you, and a press sends a ring of flips out from that spot across the whole floor, which comes to rest re-laid. You are re-solving the tiling where you touch it, not moving a cursor over it.
- **Where a headline would sit.** The cream relief tiles on the left of a wide screen and at the bottom of a tall one: colour stays around the star, right and high, and the title sits over pale tone on tone tiles.
- **Its nearest neighbour.** Swell, also flat graphic pattern changed by the hand, but that warps a regular chequer; Kintsugi, also glaze and gold, but a real bowl. Quasicrystal is pure mathematics, an aperiodic tiling solved per pixel.
- **What could ruin it.** One shift for the whole screen flips tiles along grid lines far from the hand, which reads as random lines lighting up, so the shift is a local field and each hexagon reads it at one point. It could be heavy, so it is one pass that re-solves a tile only where the field is changing. And full colour everywhere would fight the title, so colour blooms round the star and under the hand only.

## Implementation

A Penrose tiling is a pentagrid seen through a dual: every pixel can find its rhomb from five floor() calls and a handful of candidate crossings, so an infinite, never repeating floor costs one cheap pass.

Directions e_j = (cos 2πj/5, sin 2πj/5), offsets γ_j = 0.2 + small skew + f · (cos 4πj/5, sin 4πj/5), which sum to one for any shift f. A crossing of line kr of family r and ks of family s gives the rhomb kr e_r + ks e_s + Σ ceil(x · e_j + γ_j) e_j. A brute-force check on the CPU showed the containing crossing is always within one line of the guess, so four candidates per pair suffice. A hexagon flips when three lines meet, and at that moment its three rhombs share one crossing, so reading the field at each rhomb's crossing keeps the hexagon in one piece. Lens radius 3.2 tiles (3.8 pressed), strength 0.26; rings 6.5 tiles a second carrying a shift of about 0.27; lag 0.2 s. Tall screens count tiles across, so a phone keeps about seven.

- cpu · the phason field: a lens under the hand whose direction turns with the distance it travels, up to four rings sent by presses or by the idle loop, each carrying a shift that folds into the base once it has left the screen, and lagging copies of all of it
- fragment · pentagrid offsets from the field at the pixel, the guess (p - Σγe)/2.5, four candidate crossings per family pair, the rhomb that holds the pixel, then where the field is changing the same again with the field at that rhomb's crossing, for now, a moment ago and, where those differ, halfway
- fragment · glazed tiles as shallow pillows with rolled edges, each set a hair off level and mirroring a paned window, colour by rhomb type and orientation, colour bloom round the star and tile by tile under the hand, sunk joints, tiles that differ between now and a moment ago turn over from the old rhomb to the new with a warm glow, a faint sheen on each ring front, grain and vignette
