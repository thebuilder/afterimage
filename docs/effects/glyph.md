# Glyph Tide

- **The idea.** An old station departure board that has learned about the sea.
- **In the first three seconds.** A black panel of real discs under a lamp, tides of coral and ivory rolling through with that ripple of turning edges, and words surfacing in it.
- **What the pointer does.** Discs flip under your hand the instant you touch them. Press and a wave runs out and leaves its sentence behind it.
- **Where a headline would sit.** The black discs in the lower left, where the tide thins out.
- **Its nearest neighbour.** Truchet, also a grid that answers in waves. That is a diagram; this is a machine you could hear.
- **What could ruin it.** Thousands of discs could be slow, so each pixel tests only the nine nearest. Small type could be illegible, so letters are seven discs tall and lines stand well apart.

## Implementation

A disc halfway through its turn is what sells the board: thin, bright along one edge, and shading the one behind it.

Discs turn on a diagonal pin and are cut by the ray in painter's order, so overlaps are right at any angle. The halftone threshold is an 8 by 8 Bayer matrix against domain-warped noise. The sentence is set in a 5 by 7 face stored as bit masks and offset along the board per row.

- pass 1 · board state, one texel per disc: turn and colour, tide halftone, waves of text
- pass 2 · perspective ray against the nine nearest discs, lamp shadow against the same nine, panel wells
- last · edge filter
