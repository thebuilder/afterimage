# Membrane

- **The idea.** A living brain coral seen from just above, whose maze is really being grown by two chemicals as you watch.
- **In the first three seconds.** It closes over the frame in the first second, ridge by ridge, then settles into red and gold folds round a few clear pools, with sun rippling across.
- **What the pointer does.** It behaves like something alive. Flesh flinches from your hand at once, and a press eats the ridges down to the bare floor, which the coral then grows back over from the edges.
- **Where a headline would sit.** The lower left, on the darker, redder lobe of the head.
- **Its nearest neighbour.** Ebru, the other pattern that forms in front of you. There you lay the paint down; here it grows by itself, and all you can do is take away.
- **What could ruin it.** Fine detail everywhere fights type, so the ridges are large and the head falls into shade at the edges. The simulation steps are small and cheap; the first second and a half runs more of them.

## Implementation

Nobody drew the maze. It is what two chemicals do when one eats the other.

Two chemicals live in the red and green channels of a half-float ping-pong pair. Each step is a nine-point Laplacian plus the Gray-Scott reaction term; a five-point stencil grows along the pixel axes and comes out looking woven. Feed and kill drift over the frame and over time, so grooves run long in one place and break into cups in another and the pattern never quite rests. A few hollows never close and stand open to the sand. The hand is a stroke between two pointer positions that removes the second chemical. The display pass reads the field through a cubic filter, because a linear one shows the grid as facets, rounds it into a ridge profile, lays it over broad lobes, walks eight steps toward the light for shade, and adds light that comes back out of the grooves as green.

- pass 1..12 · Gray-Scott step on a 640-cell rgba16float ping-pong, 40 per frame while it first grows
- last pass · cubic height, self-shadow, groove shade, caustics, wet skin
