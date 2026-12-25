# First Snow

- **The idea.** An untouched table of snow on a winter morning, and the wish to write something in it.
- **In the first three seconds.** Cold and bright: a clean white field, the shadow of a bare tree across it, red berries, a red shed far out of focus, and a finger nobody sees drawing a heart.
- **What the pointer does.** You write with a fingertip and it behaves like snow: deep, with a ridge, blue inside. Then the weather takes it back.
- **Where a headline would sit.** The clean near snow in the lower left.
- **Its nearest neighbour.** Raking Light, also a surface you draw in. That is a keepsake pattern in gravel; this is a moment that disappears.
- **What could ruin it.** White on white goes flat, so the light is low and the shadows are blue. Only the snow near the hand changes, and the march through it is short.

## Implementation

Snow is not white. It is warm where the sun lands, blue where it does not, and the line between them is the whole picture.

The march takes eighteen steps and seven halvings. The ridge comes from a blurred copy of what was dug out, never from stamps, so strokes can cross without ribs. The tree is a grown set of 63 limbs cast along the sun, softer the higher the limb. Mirror-like glints are hashed per crystal and tested against the half vector.

- pass 1 · snow depth: fingertip trench, ridges from a diffused dug-out amount, slow refill
- pass 2 · tree shadow, small
- pass 3 · ray met with the height field, sun shadow march, light through thin edges, glints, sprig, leaves, blurred garden, flakes
