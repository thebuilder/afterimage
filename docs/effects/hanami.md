# Hanami

- **The idea.** Standing under a cherry tree in full bloom on a spring afternoon, and making the wind blow through it.
- **In the first three seconds.** A huge crown of pink and white blossom glowing against a pale blue sky with the sun behind it, a dark gnarled trunk, hazy hills and a meadow, and petals already drifting down across the view.
- **What the pointer does.** Everyone has wished they could shake a blossom tree: a swipe is a gust that bends the branches the way you swiped and tears loose a storm of petals that follows your hand, so the scene answers the gesture with something beautiful.
- **Where a headline would sit.** The trunk stands right of centre and the crown fills the top, so the lower left is soft sky over hazy hills and meadow under the title.
- **Its nearest neighbour.** Meadow lets you run a hand through golden grass in a single shader. Hanami is a three.js tree with real branches, two hundred thousand flowers lit from behind, and petals you tear loose with a gust.
- **What could ruin it.** Too heavy, so the flowers are one instanced low-poly mesh, the petals in the air a ring of 2600 instances, the shadow map is drawn once and the scene is drawn at about 2 megapixels. Too sweet, so the bark is dark and gnarled and the light comes from behind.

## Implementation

If bark, blossom and the petals' starting points share one bend function of position, the whole tree moves as one thing without any skeleton.

Each flower's whole instance is bent by the sway at its own origin, so petals never shear off their flower; the bark bends per vertex with the same function, and the tips, far from the trunk, move most.

- start · a recursive cherry grown from a seed: a flared, rooted trunk and tapered Bezier tubes for the bark that leave along their parent, spurs with bunches of seven flowers, the light through the crown counted in a coarse grid, one painted 512 px flower texture
- cpu · breeze plus your gust, petals shed from the swayed flower positions, flight toward the moving air with a slow fall and flutter, the hand's wake, a puff on tap
- three.js · a sky with the low sun, a snowy range and woods in flower; a meadow of 84000 blades with fallen petals running into the mist; bark and instanced flowers bent by the same function in their vertex shaders; petals lit by light coming through them
- post · depth of field gathered from the depth buffer, a small bloom on the sun, ACES tone mapping, sRGB and dither
