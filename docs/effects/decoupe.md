# Découpé

- **The idea.** A wall of painted paper cut-outs that is never finished, because you can always move one.
- **In the first three seconds.** Full colour at once: white fronds on vermilion, yellow on lilac, ultramarine on sky, and an unseen hand trying a leaf somewhere else.
- **What the pointer does.** You arrange real things. Each piece lifts, swings and drops, and the composition you leave stays.
- **Where a headline would sit.** The bare cream sheet in the lower left, with a few pencil lines on it.
- **Its nearest neighbour.** Papercut, also paper, is one landscape you look into. This is loose pieces you compose.
- **What could ruin it.** It could turn to clutter, so new pieces look for room and colours that would vanish are skipped. Pieces out of reach of a pixel are skipped too.

## Implementation

Paper reads as paper from its edge: a white core, a slight curl, and a shadow that is never the same width twice.

A weed is a stem with fingers folded about it, read only for the three nearest and joined with a small smooth union; a flower is a polar outline with uneven lobes. The hit test runs the same formulas on the CPU. Shadow width follows a slow noise, so edges seem to lift by different amounts.

- cpu · up to 20 pieces with turn, lift and swing on springs, stacking order, hit tests on the same outlines, an idle hand
- single pass · cream wall sheet, eight ground sheets, then each piece in order with two-part shadow, brush relief and lit cut edge
