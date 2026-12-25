# Misted

- **The idea.** A fogged window on a rainy street at dusk that you wipe clear with your hand, and that slowly mists over again.
- **In the first three seconds.** Blue evening and amber shop light, soft through misted glass; then an unseen finger draws a heart in the breath and the street shows through the line.
- **What the pointer does.** A fingertip wipes a line, a press wipes with the side of the hand. Water gathers under the stroke and runs, your mark stays, and over a few seconds the glass forgets you.
- **Where a headline would sit.** The fog itself. Untouched glass is a soft, low-contrast surface, and the lower left sits on the dark pavement.
- **Its nearest neighbour.** Rack Focus, the other view of a city at night through a lens. There you pull focus along an avenue; here the glass between you and the street is the subject, a wet surface that remembers where you touched it.
- **What could ruin it.** Bokeh alone looks like a stock photo, so there is a real street behind the glass with depth, traffic and people going home. Blurring it at full size would be slow, so it is drawn and blurred small. Wiping could get old, so drops keep running and the finger draws something new when you leave it.

## Implementation

A drop on a window is only a second lookup into a picture of the street, turned upside down, so one small render can stand behind the glass, inside the fog and in every drop on it.

The street is a perspective box: two walls of shopfronts, awnings and upper windows, a road that gives them back drawn out by its own grain, lamps, a signal, cars and silhouettes under umbrellas. It is drawn once a frame at 720 texels, then blurred along each axis at 150 for the glow that fogged glass keeps. The window's own state is a half-float ping-pong: red is how clear the glass is, green is water. The pointer is stamped as a capsule from the previous position to this one, which keeps fast strokes continuous, and pushes water to its lower side. Drips are analytic: each lane holds one drop whose head hangs, lets go and catches, and both passes evaluate the same path from a shared module, so the head always sits on its trail. In the present pass a drop is a tear-shaped lens with its own normal: it samples the street mirrored through itself, darkens at its far rim and carries a glint. When nobody is there an unseen finger draws a heart, and the next time a smile.

- fragment · the street, 720 px on its long edge: shops, lamps, traffic, umbrellas and wet reflections
- fragment × 2 · separable blur at 150 px for the glow behind the fog
- fragment · window state, up to 1100 px, rgba16float ping-pong: clear and water, finger stroke with a pushed-up edge, patchy refog, running drops
- fragment · fog, wiped glass, water ridges and three sizes of refracting drops
