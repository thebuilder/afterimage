# Siesta

- **The idea.** A real room in the afternoon where you turn the blind and watch the sun change everywhere at once.
- **In the first three seconds.** A dim, warm plaster room, a bright window behind a wooden blind, sun stripes on an oak desk with a vase of olive branches, and a striped patch of light on the floor with leaf shadows in it, while the slats drift and dust turns in the beams.
- **What the pointer does.** Turning the slats is the light switch of the whole scene: the stripes widen, narrow and close on the desk and the floor, the beams fade, and the room dims or fills with warm bounce, so one small gesture changes everything you see.
- **Where a headline would sit.** The window and desk sit centre right and the sun falls right of centre, so the lower left is dim floorboards in shade.
- **Its nearest neighbour.** Lancet also throws window light on a floor, but through coloured glass with the pointer as the sun. Siesta is the first three.js scene: a furnished, photographic room where you operate the blind itself.
- **What could ruin it.** Too heavy, so the scene is drawn at no more than about 2 megapixels, the shadows of the desk things are rendered once, the slats are a formula instead of a shadow map, and the beams run at half resolution. Fog, so the beams are compressed before they are added and thin out near the floor and the window.

## Implementation

Shadows of a blind need no shadow map: the slats are a known row of boards, so whether the sun gets through is a little formula of the point and the slat angles.

The sun's penumbra widens by its angular size times the distance to the slat that casts it. In the air the slat shadows are box-filtered five times wider, or sheets of light seen edge-on alias into moire. The beams are compressed before they are added so they never lift the black point.

- start · oak, plaster, cloth and brass baked from periodic noise into mipmapped textures; a dark studio of window and floor cards prefiltered for reflections; the shadow map of the desk, vase, branches and books rendered once
- cpu · drag to tilt, each slat following the one above, a draft on the lower slats, idle drift, how open the blind is, the camera's slow look round
- three.js · the room in a half-float MSAA target: physical materials whose sun is multiplied by the window and slat formula, a skylight area light, warm bounce, dust motes lit by the same formula
- post · beams marched at half resolution through the room's air up to the first surface, a small bloom, ACES tone mapping, sRGB and dither; then copied to the stage's WebGPU canvas
