# Ebru

- **The idea.** Turkish paper marbling: drop paint on water and pull a stylus through it, with edges that stay crisp however far you comb.
- **In the first three seconds.** A dark tray already marbled into rings and fine stripes of cream, oxblood, ochre and indigo, and a wide comb is being drawn down through it, bending the stripes into waves, before three small flowers are laid and pulled into tulips.
- **What the pointer does.** Press and a drop of paint lands under your hand, pushing every ring around it outward; hold and it keeps spreading. Drag and you pull a stylus through the paint, dragging the rings into feathers and teardrops behind it. Nothing you do blurs, because every move is exact.
- **Where a headline would sit.** The lower left: the unseen hand drops its paint away from it so the dark size shows there, and the tray darkens toward that corner.
- **Its nearest neighbour.** Ink, where you drag through a fluid and colour curls. Ink is a soft, diffusing fluid simulation; Ebru never diffuses, it folds crisp flat colours into patterns, and pressing adds paint as well as moving it.
- **What could ruin it.** Replaying many moves for every pixel could be slow, so finished moves are baked into a texture, the list is capped at 40, and the tray is only redrawn while something is moving. A bake resamples the paint once, which could soften it, so only moves that have stopped are baked, and squeezed areas average over the pixel's footprint. A drag with too long a stylus step could fold the paint over itself, so each stroke's push ramps in and out over at least its own length.

## Implementation

Marbling moves are invertible formulas, so the paint never has to be simulated: undo the moves per pixel and the pattern is exact at any resolution.

A drop of radius r at c maps a point at offset v to c + v sqrt(1 - r²/|v|²) when undone, which keeps area, so a drop dropped into rings squeezes them into fine bands. A stroke from a to b slides points along its direction by 0.85 of its length times exp(-d/w) across it and a ramp along it that rises and falls over at least the stroke's length, so the push never folds the paint. A comb is a row of tines across the whole tray, shaped by a raised cosine, with a front that moves along it. A pixel whose edge coverage is partial blends the drop's colour with whatever lies beyond it. Moves are baked sixteen at a time once 28 are kept.

- fragment · bake, when the list is long: replay the oldest finished moves over the last bake into an rgba8 texture
- fragment · tray, only when a move changes: undo up to 40 moves per pixel, carrying the 2x2 Jacobian for antialiased drop edges and footprint-averaged reads of the bake
- fragment · picture: the paint as a wet skin whose borders catch the light, a paned window mirrored in it, a steel stylus with its shadow and its image, and the paper strip that skims it
