# Liquid Chrome

- **The idea.** Droplets of liquid chrome rising out of a mirror-flat pool in a film studio.
- **In the first three seconds.** Glossy and slow: heavy drops stretch out of the metal and hang there, carrying a whole lit room on their skin.
- **What the pointer does.** The metal answers like a magnet is under your hand: a peak climbs toward it. A press strikes the pool, and the ring runs through every reflection in it.
- **Where a headline would sit.** The long calm stretch of pool in the lower left.
- **Its nearest neighbour.** Ferro, the other liquid that answers a magnet. Ferro is black and grows spikes; this is bright, round and all reflection.
- **What could ruin it.** Metaballs are a familiar demo, so the room has to carry it: the softboxes have ribs, frames and real positions. It draws a little under full size with its edges filtered, which keeps the march affordable.

## Implementation

The metal look comes from what the surface reflects, not from its colour.

Seven droplets and a rippling pool share one distance field, joined with a polynomial smooth minimum so they neck and part like a liquid. The environment is what makes it read as metal: rectangular softboxes that hang at real heights with ribs and black frames, a warm sunset wall on one side and magenta on the other. Because the boxes have positions rather than just directions, their reflections slide and shrink the way they do on a real car. Rays that skim the pool run out of steps before they reach the far side, so those fall back to the flat mirror.

- pass 1 · sphere-traced pool and droplets, one reflected bounce, softboxes placed in the room
- pass 2 · edge filter and upscale
