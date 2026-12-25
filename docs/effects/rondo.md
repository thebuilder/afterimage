# Rondo

- **The idea.** A beautiful round music machine that plays whatever you light up.
- **In the first three seconds.** Brushed metal at dusk with soft pads glowing blue to amber, a knob turning, light chasing round the rim.
- **What the pointer does.** You write music by touch and hear it on the next turn. The tune stays yours until you change it.
- **Where a headline would sit.** The dark table in the lower left, off the edge of the instrument.
- **Its nearest neighbour.** Side A, the other thing that turns and plays. That plays one record; this plays you.
- **What could ruin it.** Sequencers can look like tools, so there are no labels and no grid lines. Sound stays off until you press, and can be muted.

## Implementation

On a round score there is no beginning, so anything you draw is already a loop.

The metal's grain runs round the centre, so its highlight stands as a bright wedge that stays put while the parts turn. A pad's glow is its own colour through a soft dome, plus what its lit neighbours spill on it. Spill on the metal is summed only from cells near the pixel.

- cpu · 128 cells, playhead, pad pressure springs, idle rewriting, synthesised plucks with echo
- single pass · anisotropic spun metal, translucent pads lit from beneath, light spill, knob and rim lamps
