# Cradle

- **The idea.** The best desk toy there is, in good light, and you may touch it.
- **In the first three seconds.** Polished steel against deep green, warm panes of sun over a pale desk, and the first ball already on its way down.
- **What the pointer does.** You take hold of a ball and feel its arc, shove the others with it, and let go. Each knock lands with its own clack once sound is on.
- **Where a headline would sit.** The bare sunlit desk in the lower left.
- **Its nearest neighbour.** Mobile, the other hanging thing. That turns slowly in the air; this keeps time.
- **What could ruin it.** Mirrors in mirrors can cost a lot, so rays stop after a few bounces and resolution is capped. A loud clack would annoy, so sound waits for a touch and can be muted.

## Implementation

A cradle works because the knocks are not simultaneous: solve them in order from the side of the blow and momentum walks through the row by itself.

Every ray is tone mapped before it is averaged, so a bright window reflected in one of a pair of samples does not leave a jagged edge. The lines are swept capsules with coverage from their width in pixels. Sunlight tests the window's panes along the sun direction from every hit, including those inside the mirrors.

- cpu · five pendulums, sequential impulses swept from the side of the blow, grabbing on the arc, synthesised clacks
- single pass · exact ray intersections, up to four mirror bounces, area light shadows, paned sun, edge filter
