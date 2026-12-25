# Dye House

- **The idea.** Dip-dyed silks drying in a bright hall that you can take hold of and pull.
- **In the first three seconds.** Five tall silks in saffron, magenta, teal, indigo and coral sway in a draught in front of tall windows, glowing where the light comes through, with window patterns of sun on the floor.
- **What the pointer does.** You hold real cloth: press on a panel and it comes with your hand, twisting and folding as you pull, and swings back when you let go, which is exactly what anyone wants to do with a curtain of silk.
- **Where a headline would sit.** The wet stone floor along the bottom left, under the hems.
- **Its nearest neighbour.** Mobile hangs rigid plates in a gallery and Windwall ripples metal fins; Dye House is soft cloth, simulated, that you grab and pull, lit from behind so its colour glows.
- **What could ruin it.** Too heavy, so the cloth is five small grids on the CPU with fixed iterations and long-range tethers instead of more iterations, and the scene draws at about 2 megapixels. Rubbery or plastic cloth, so stretch is stiff and squash soft, the tops are gathered into folds, and the light comes through the dye.

## Implementation

Silk reads as silk from two things: it folds but never stretches, and light comes through it coloured by the dye.

Long-range tethers keep every point within its rest distance of the nearest ring, which stops the long panels sagging longer under gravity without the cost of many more solver passes.

- start · five particle grids gathered onto rings, an old hall of flaking limewashed brick with arched steel windows, oak trestles and copper vats
- cpu · Verlet steps with gravity and air acting through each point's normal; distance links with stiff stretch and soft squash; long-range tethers to the nearest ring; the grabbed point follows the hand on a plane facing the camera
- three.js · the silks as the sun sees them, drawn into a tint map that colours every beam and shadow; silk with wicked dye and slubs, lit through by the sun and by whichever window stands behind each pixel; wet flagstones that mirror the room; dusty shafts walked at a quarter of the size
- post · bloom on the windows, ACES tone mapping, vignette, sRGB and dither
