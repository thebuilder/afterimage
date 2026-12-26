# Three Mirrors

- **The idea.** One handful of cut glass between three mirrors, which make a whole globe of it.
- **In the first three seconds.** A jewelled globe with a lamp inside throws flowers of light on a marigold wall. It turns slowly, while its glass slides and every flower on it opens into another.
- **What the pointer does.** You turn a kaleidoscope. The globe goes with your hand, the glass falls the new way, and the pattern you leave is one nobody has seen. A tap makes the pieces jump.
- **Where a headline would sit.** The open yellow to the left of the globe, down to the lower left corner.
- **Its nearest neighbour.** Whirl is also turned by hand and Quasicrystal is also a pattern with strict symmetry. Here the pattern is real glass that falls about, and it never comes back to the same picture.
- **What could ruin it.** Looking like a printed ball, so every stone bends the light behind it; too much going on, so the wall is one colour; and a pattern that hardly changes, so the glass is turned further than the globe.

## Implementation

The mirrors lean together at 90, 60 and 36 degrees. Those angles close up: following a cell through them gives exactly 120 pictures that cover a sphere (symmetry.ts). So nothing is traced through mirrors. Each piece of glass is one mesh drawn once for every picture that can be seen.

- start · each stone is a list of planes; the mesh and the shader both come from that list
- each frame · the pieces tumble in the flat cell as groups of discs (tumble.ts), in three layers that slide over each other, and are then laid on the sphere
- the cell drawn flat · four small textures, the light with none, one, two and three layers of glass over it
- glass · a ray is bent into the stone, followed from plane to plane until it leaves, folded back through the mirrors and looked up in the flat picture of what lies below, a little apart for red and blue
- core · dark enamel with a gold wire where two mirrors meet, lit from inside, with shadows and stains from the glass above
- wall · the same folding, seen from the lamp in the middle of the globe

A mesh drawn for the flat pictures must not be instanced: 72 copies multiplied on top of each other came out black.
