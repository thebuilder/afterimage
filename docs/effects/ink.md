# Ink

- **The idea.** Ink dropped into clear water over a light table, with the real behaviour of water underneath it.
- **In the first three seconds.** Bright and quiet: jets of indigo, rose and saffron meet in lit water, fold into one another and break into curls.
- **What the pointer does.** Your hand is in the water. It pushes a current, the current curls into pairs of eddies, and the ink you leave behind shows every one of them long after you stop.
- **Where a headline would sit.** The clear, bright water between the blooms.
- **Its nearest neighbour.** Ebru, the other colour on water. There paint lies on the surface and keeps its edges; here it is in the water, and it folds, thins and mixes.
- **What could ruin it.** Three inks can end as mud, so they absorb light like real dyes, the stronger one keeps its colour where two meet, and all of them slowly thin out. Solving the pressure takes sixteen passes, which is why the water runs on a much smaller grid than the ink.

## Implementation

The water and the ink run on different grids: 320 cells for the motion, 1,180 for what you see.

A small incompressible fluid solver. Each step looks backwards along the velocity to find what arrives at a cell, which stays stable at any speed, adds a force along the curl gradient to put back the eddies that this smears out, and then removes the part of the motion that would squeeze the water: the divergence is solved for a pressure with sixteen Jacobi steps, starting from last frame's answer, and its gradient is taken away. That projection is what makes a push roll up into a pair of eddies instead of just spreading. Wherever there is ink the water is also stirred by small eddies of its own, which is what breaks a falling plume into curls. The inks are three amounts carried on a finer grid, and colour is the light left after passing through them, so where they overlap they darken the way dyes do.

- pass 1 · advect the water, add curl, drops and the hand
- pass 2..18 · divergence, then 16 Jacobi pressure steps
- pass 19 · subtract the pressure gradient
- pass 20 · carry the ink
- last pass · light through the ink
