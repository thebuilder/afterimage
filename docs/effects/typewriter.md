# Carriage Return

- **The idea.** A real typewriter on a desk that you type on by pressing its keys, with every letter landing on the page for good.
- **In the first three seconds.** A glossy red typewriter under a desk lamp, its type bars flicking up one after another as a letter types itself onto the page, carriage stepping, bell ringing near the line's end.
- **What the pointer does.** Pressing a key does what a typewriter does: the key sinks, the bar strikes, the letter appears and stays, so you are writing, not stirring a field, and the space bar and return lever work too.
- **Where a headline would sit.** The green leather blotter and walnut desk along the lower left, in front of the machine.
- **Its nearest neighbour.** Side A is also a working machine on a desk, but it plays sound from a spinning record; Carriage Return is about keys, levers and marks that stay, a persistent page you build letter by letter.
- **What could ruin it.** Looking like a toy, so the body is rounded enamel with chrome, real key rows, a fan of type bars and a ribbon; letters too small to read, so the camera frames the page and the line being typed sits above the ribbon guide; a clack that sounds synthetic, so each strike is a fresh noise burst with a hollow frame thud and a brief metal ring, under a tenth of a second.

## Implementation

A typewriter feels real when every press makes a mechanical chain you can see and hear, key down, bar up, clack, carriage step, and leaves a mark that never goes away.

The page is never redrawn: each letter is stamped once into the canvas and the texture is uploaded only when a letter lands, so a full page costs nothing extra per frame.

- start · rounded enamel body, instanced key caps with a glyph atlas, chrome rings and levers, a fan of 40 type bars, ribbon spools, platen and carriage; paper as a curved strip whose texture is a 1024 x 2048 canvas
- cpu · ray test against caps, rings and levers; each strike queues a landing 45 ms later that stamps the glyph into the paper canvas, steps the carriage and plays the clack; returns ease the carriage home and feed a line
- three.js · walnut desk and green leather blotter, room environment for the enamel and chrome, a warm lamp with shadows and a cool window light
- post · bloom, ACES tone mapping, vignette, sRGB and dither
