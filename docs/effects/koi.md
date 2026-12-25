# Koi

- **The idea.** A sunny koi pond seen from above, where the fish come to a still hand, flee a quick one and race for food.
- **In the first three seconds.** Bright water over pale stones with sunlight dancing on them, and a handful of red, white, gold and black koi gliding in slow arcs, bodies flexing; a few seconds in a pinch of food lands, rings spread and the fish swing round to gulp at it.
- **What the pointer does.** The fish read your hand the way real koi read a person at the edge: hold still and the nearest drift over to look, move fast and they bolt, press and food lands where you pressed and they all race for it. Every move leaves ripples that bend the whole picture.
- **Where a headline would sit.** The lower left: the fish steer away from it on wide screens and the water there is calm stones and shade.
- **Its nearest neighbour.** Lido, also water seen from above with ripples and caustics. Lido is an empty pool about light; here the water is a stage for living fish that respond to you.
- **What could ruin it.** Fish drawn as ovals would look cheap, so they have tapered bodies with heads, forked tails, trailing fins, real variety patterns, scales and a sheen, and they bend along a spine. Flocks can look mechanical, so each fish has its own wander, speed and depth. Ten detailed fish per pixel could be slow, so each fish is skipped outside its bounds and the effect is capped at 1.25x pixel density.

## Implementation

A believable fish is mostly in the spine: a head that steers plus points that follow at fixed spacing gives bending for free, and a travelling wave on top turns gliding into swimming.

Nine fish on wide screens and six on phones, each with ten spine points; turn rate limited and speeds between slow cruise and a dash. The ripple step is twice the height minus the last, plus 0.24 times the Laplacian, times 0.986. Food lands four pellets at a time, auto-fed every 16 to 24 seconds when nobody is there. Fish deeper down are bluer, softer and fainter.

- fragment · ripple height on a rgba16float grid of 480 on its long edge, the wave equation with damping, dents from the hand, food, gulps and shallow fish
- fragment · pond: refracted stones, weed and caustics, shadows of fish and leaves, koi with fins, tail, variety patterns, rows of scales and depth tint, fish shading the ones below them, sky and canopy reflection with fresnel, glints, lily pads and flowers, ginkgo leaves and food
- cpu · ten-point spines, steering from wander, food, the hand, separation and the edges; food, gulps and drifting leaves
