# Daybreak

- **The idea.** Being one of the balloons at sunrise over a rock valley, and steering the only way a balloon can: by height.
- **In the first three seconds.** A striped balloon hangs close on the right, gently rising and falling, while dozens more drift at every distance over a sunlit valley of pink and cream rock under a dawn sky.
- **What the pointer does.** Holding fires the burner and you feel the lag, then the climb, and the fleet and ground start sliding a different way as you reach a new wind layer; tap for a short blast, release to sink.
- **Where a headline would sit.** The valley floor along the bottom left is soft and hazy under the title; our balloon sits on the right.
- **Its nearest neighbour.** Sea Breeze flies a kite by its lines over a beach at midday; Daybreak is a slow vertical flight at dawn where height is the control and the other balloons show the wind.
- **What could ruin it.** Too heavy, so the terrain is two grids that follow the camera with shadows marched per vertex, chimneys and trees are placed on the GPU and only the placed ones drawn, the fleet is three instanced meshes, and the scene draws at about 2 megapixels. Too slow to feel, so the burner flame and envelope glow answer at once while the climb follows.

## Implementation

A balloon is a heat store with a lag: burner heat raises lift, cooling bleeds it off, and the only steering is the wind at whatever height that leaves you.

The terrain mesh is a fixed grid moved with the camera and snapped to its spacing, so the land is endless and never swims, and the CPU keeps its own copy of the height function for ground clearance.

- start · an atlas of eight gore designs painted on a canvas, a scalloped lathe envelope, instanced envelopes, baskets and cables for the fleet
- cpu · burner heat with lag, buoyancy and drag, ground clearance, three wind layers by height, a pilot that holds a wandering height when idle, a fleet that wraps round us
- three.js · a fine near patch and a coarse far grid that follow the camera, displaced by a valley network, an eroded fbm, gully ribs and strata, sun shadows marched per vertex, per-pixel normals with rain flutes, tuff bands, fields; a dawn sky; height fog integrated along each ray; envelopes lit through the fabric with burner glow
- gpu placement · a pass writes one texel per ground cell (where a chimney or tree stands, its height, its sun), read back every few seconds so only placed ones are drawn, and a sun shadow map of the ground, chimneys and trees over the near valley, redrawn only when they are re-placed
- post · bloom on the sun and flames, ACES tone mapping, sRGB and dither
