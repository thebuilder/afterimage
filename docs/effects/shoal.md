# Shoal

- **The idea.** Diving into sunlit shallows where a huge school of silver fish wheels around you and reacts to your hand.
- **In the first three seconds.** Rays of sun slant down through teal water onto rippled sand netted with moving caustics, while a ball of hundreds of silver fish turns slowly overhead, flanks flashing, under the bright, rippling surface.
- **What the pointer does.** It is what anyone does at an aquarium: hold to sprinkle food and the hungry fish break from the ball to chase the flakes; sweep fast through the school and a fright runs through it in a flashing wave before it closes up again.
- **Where a headline would sit.** The school mills right of centre and up toward the surface, so the lower left is dim sand and a rock in shade under the title.
- **Its nearest neighbour.** Koi also has fish, seen from above in a pond as painted shapes. Shoal is a full three.js underwater scene from inside the water: a 700 fish school with caustics, light shafts, absorption and Snell's window.
- **What could ruin it.** Too heavy, so the fish are one instanced mesh driven by a grid-based flock on the CPU, the scene is drawn at about 1.9 megapixels and the beams at half resolution. Murk, so the beams are compressed before they are added and the water darkens to deep blue with distance.

## Implementation

Underwater is mostly one function: light lost and gained along each view ray. Apply it once from the depth buffer and everything sits in the same sea.

Each fish banks into its turns, and a frightened fish rolls back and forth, so silver flashes come from the flock itself rather than from a sparkle effect. Caustic nets fade to their mean below their pixel footprint so the far sand does not shimmer.

- start · dunes, rocks and sea grass built from noise; a sea environment prefiltered for the silver reflections
- cpu · 720 fish on a uniform grid: separation, alignment, a milling ring per fish, food, the hand, fear passed between neighbours; matrices and tail phase into one instanced mesh
- three.js · physical materials whose sun is multiplied by an analytic caustic net, a shadow map of the school on the sand, the surface as Snell's window, marine snow, food flakes, into a half-float MSAA target
- post · light shafts marched at half resolution, absorption and in-scatter from depth, a small bloom, ACES tone mapping, sRGB and dither
