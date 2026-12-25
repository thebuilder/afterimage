# Tesla Arc

- **The idea.** A Tesla coil firing in an old brick power hall, with a film of water on the floor.
- **In the first three seconds.** Tense and dark: a copper coil hums, then a white-blue bolt cracks out and for a moment you see the whole room.
- **What the pointer does.** The bolt comes to you. Your hand is the nearest ground, so the coil strikes it and keeps striking, and the light in the hall swings round as you move. Hold and it roars: the bolt thickens and the whole hall lights up.
- **Where a headline would sit.** The dark brick left of the coil and the floor in front of it.
- **Its nearest neighbour.** Vigil, the other dark room lit by its subject. A candle leans and gutters; this attacks.
- **What could ruin it.** Lightning is loud and flashing fights reading, so bolts overlap instead of blinking and the room never goes fully black between them. It draws at 0.85 of the screen with its edges filtered.

## Implementation

The bolts are the only lamps in the room, so every surface tells you where they are.

A bolt is a line between two points pushed sideways by noise with straight runs between its corners, because lightning kinks and does not curve. The coil is a small distance field inside a bounding box, so the empty hall costs nothing to march. Each bolt lights the room as three lamps spread along its length, on the brick, on the winding and in the haze. The hall is a box worked out in closed form, bricks, windows and all, which makes it cheap enough to look up again in the corrugated aluminium and in the wet floor, where the coil and the bolts are traced a second time.

- pass 1 · sphere-traced coil, brick hall with arched windows, six forked bolts, traced wet-floor mirror
- pass 2 · edge filter and upscale
