# Helium

- **The idea.** Four foil numerals, 2027, that you fill with helium until they lift, creak tight and go up.
- **In the first three seconds.** A tall panelled room in morning sun, three plump mirror-bright numerals swaying on their ribbons, throwing scraps of light over the wall. The 7 is limp with its foot on the floor.
- **What the pointer does.** Hold a numeral and it hisses, crackles and swells out of its creases until it floats. Pull one about on its ribbon and it bumps the others. Fill all four and the ceiling lets go of the confetti.
- **Where a headline would sit.** On the dark floor and the low wall at the lower left, under the ribbons.
- **Its nearest neighbour.** Liquid Chrome is also mirror metal, but it is a fluid with no place around it. Here the mirror is thin foil that holds air, it hangs in a real room and shows it, and your hand changes how full it is.
- **What could ruin it.** Smooth tubes with a chrome shader on them. So the shapes are real flat sheets, cut out, welded at the seam and blown up in a simulation, and every crease comes from that. And an empty studio, so there is a room with a window, mouldings and an oak floor to reflect.

## Implementation

- `foil.ts` cuts each outline from a triangle lattice, welds the rim and blows the sheet up with edges that do not stretch, gas pressure rising with height. Six steps of filling are kept and mixed in the vertex shader. The outline has to be a true distance all along the rim: a jump in it leaves torn teeth on the seam.
- The limp part is not simulated live. `BODY` in `balloons.ts` hangs, folds and shortens whatever the gas has not reached, and lays on the boards what would go through them. `tie()` in `bodies.ts` repeats that sum, so ribbon and hose follow. The physics itself uses the undeformed tie: the swing of the limp end fed back into the ribbon once, and threw the 7 out of the room.
- Reflections look up a cube picture of the room, corrected for where the ray lands. Neighbours are met as flat pictures that know which way they face. Both are blurred by how fast the mirror bends across a pixel, or tight curves sparkle.
- Sun thrown off the foil: each triangle is drawn where its light lands, as bright as it has shrunk.
- `shade()` weighs its outer taps by the place within a texel, so the shadow edge shows no steps.
