# Behind the Falls

- **The idea.** You are standing behind a waterfall, and your hand parts the water to show the valley outside.
- **In the first three seconds.** A dark, mossy cave frames a bright curtain of falling water with green mountains glimpsed through it, ferns stirring at the lip and light rippling over the roof.
- **What the pointer does.** Everyone wants to put a hand into falling water. Here the hand opens the view: the valley appears in the gap, the gap falls with the water, and the sun comes in after it.
- **Where a headline would sit.** The dark stones and shaded pool in the lower left.
- **Its nearest neighbour.** Misted wipes a foggy window and Dye House pulls hanging cloth. This is falling water in a real landscape, and what you open closes again by itself as more water comes down.
- **What could ruin it.** A flat white sheet, so the water is two torn layers with the valley showing between strands; a gap that looks cut out, so its edge is ragged and the wake falls with gravity; and cost, so the valley is drawn once and only the water, light and leaves move.

## Implementation

Measured in fall time instead of metres, accelerating water moves at one steady rate, so its pattern stretches by itself and the wake of a hand is a plain shift of a small texture.

The rock, pool and leaves all read the same field as the water, so opening a gap brightens exactly the stones the sun would reach through it.

- start · a height map of limestone towers and a river, then one ray march of the forested valley into a mipmapped texture, drawn in strips; a cave arch, boulders, ferns and creepers built on the CPU
- sim · a 384 x 320 field in fall time that holds how far the water is parted, its sideways push and its foam, moved down by free fall and split by the swept hand
- three.js · two sheets of strands bending the valley, foam and spray at the foot, a pool that mirrors the mouth and the stones, wet rock and translucent leaves lit by what now stands in the opening
- post · sunlight marched through the spray at quarter size, bloom, ACES tone mapping, sRGB and dither
