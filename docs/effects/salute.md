# Salute

- **The idea.** New Year's Eve over a whitewashed harbour town, and the rockets go where your finger goes.
- **In the first three seconds.** Blue hour. A hill of white houses stands round a harbour, windows lit, with the last of the day behind the windmills. A shell opens over the water, and every wall in town takes its colour, then the bay does.
- **What the pointer does.** Tap the sky and a rocket leaves the water for that spot. Hold, and it climbs to your fingertip and follows it, writing in sparks. Let go and it goes off there, and its stars keep the speed you gave it. Two fingers, two rockets.
- **Where a headline would sit.** At the lower left, on open water in front of the headland.
- **Its nearest neighbour.** Lanterns also fills an evening sky over water, but those are things that drift. This is about light: a flash that lands on eight hundred houses, throws their shadows and is gone.
- **What could ruin it.** Coloured dots on black. So the fireworks are only half of it: there is a town for them to light, water to double them and smoke to hang in the way. And stars that look like a screensaver: so they are thrown, dragged, burn from white to colour to charcoal, and fall.

## Implementation

- The camera stands on a tripod, so the town is drawn once per picture size into three buffers (colour, normal and distance, own light) and never again. `STILL` works out the evening light on it from sixteen directions of sky, and the street lamps are added as small squares.
- A map of roof heights seen from above (`survey`) answers every question about what stands in the way: sky for the still light, and, once per shell and per view, a walk towards the shell for its shadow. No shadow maps.
- Everything exists twice: as seen, and as the harbour sees it (`below`, flipped at y = 0). The flipped view reaches a whole frame further down, because the high shells are mirrored below the edge of the picture. The flip makes `uVP[1][1]` negative: take its absolute value for sizes, or stars subtract light.
- A star's path is a formula of its age (`path()` in `shells.ts`). Launching a shell writes one slot of attributes and nothing is updated afterwards. Only a climbing rocket sheds sparks from the CPU.
- All sounds are noise under fixed filters. No pitch, no glides.
- The ground mesh bends with the shore line, and every house stands on a terrace wall of its own. On a straight grid the terrace edges come out as teeth between the houses.
- The grain along a star's tail is fixed to where it was shed, not to the star, so tails hang and thin out instead of travelling as tubes.
