# Perihelion

- **The idea.** A slingshot for comets, in a sky worth throwing them across.
- **In the first three seconds.** A bright sun boiling in rose and amber gas, blue dust to the left, fine curved trails crossing the dark.
- **What the pointer does.** You pull back, see the orbit you are about to make, and let go. A good throw loops the sun; a bad one ends in it.
- **Where a headline would sit.** The blue-black dust in the lower left, away from the sun.
- **Its nearest neighbour.** Isobar, also seen from space, looks down at one planet. This looks out.
- **What could ruin it.** Orbits can fly off and leave an empty screen, so new comets keep arriving by themselves. The nebula would be too slow to redraw, so it is not.

## Implementation

Showing the path before the throw turns a physics toy into a game: now you can aim.

The predicted path runs the same integrator as the flight, so the dots are where the comet will go. Trail segments are cut flat at both ends, so joins do not bead. Tails point away from the sun and lengthen as the comet falls in.

- once per size · nebula, dust and stars
- pass 1 · exposure plate, one segment of light per comet per frame
- pass 2 · sky, sun, planets, trails, comets with tails away from the sun, aiming path
