# Harmonograph

- **The idea.** A brass drawing machine that traces a fine, ever-tightening figure in gold ink on green card, and that you can push.
- **In the first three seconds.** Two brass arms are already swinging, and big confident loops of wet gold race across deep green card; within seconds dozens of fine lines have built up into a woven figure.
- **What the pointer does.** The pointer pushes the pendulums the way a hand would: sweep across the sheet and the pen is flung wide in that direction at once, then winds back into the figure. The sheet keeps every push, so each drawing is a record of how you handled the machine.
- **Where a headline would sit.** The bare green card on the left. The figure is drawn right of centre and never leaves its circle.
- **Its nearest neighbour.** Ink, the other effect where ink lands on paper. Ink is a fluid that blooms and drifts; here a single precise line is laid by machinery, nothing moves once drawn, and the picture is made of time.
- **What could ruin it.** A shader redrawing the whole curve every frame would be slow, so the sheet keeps the ink and only the pixels near this frame's stretch of path do any work. Thin lines on a flat ground read as a chart, so the ink has thickness and shine and the card has fibres, a plate mark and raking light.

## Implementation

Keeping the drawing in a texture and inking only the stretch of path the pen covered this frame makes an endlessly growing figure cost almost nothing, however many loops it holds.

Each axis is the sum of two damped sines at nearly equal frequency, so the axis beats slowly, and the axes run in a simple ratio that changes from sheet to sheet; the whole is rotated by a slowly turning table. Each pendulum's amplitude and phase are carried on the CPU. Pointer movement, turned into the table's frame, is added to the pendulums' velocity: position and new velocity give a new amplitude and phase, capped so the pen stays on the card, and the pen swings off on the new path without a jump. The ink lives in an rgba16float ping-pong buffer at screen resolution: red is how thick it lies, green how wet it is. Each frame the CPU evaluates the pen along the frame's stretch of pendulum time and passes the bounding box; pixels outside it copy their ink and return. The present pass takes the slope of that thickness as a normal, so every line is a small ridge of gold flake that mirrors a window and a lamp, brighter while it is wet. When the swing has died away the pen lifts, the sheet clears, and a new one begins with the next ratio.

- cpu · each pendulum's amplitude and phase carried frame by frame; pointer movement added to their velocity as a push; sheet timing and the box the pen swept this frame
- fragment · ink pass on a screen-sized half-float sheet: pixels outside the swept box copy through; the rest measure distance to flat-ended segments of the path and add thickness and wetness
- fragment · cotton card with fibres and a plate mark, gold relief lit from the ink's height, wet shine behind the pen, brass arms and boss with their shadows
