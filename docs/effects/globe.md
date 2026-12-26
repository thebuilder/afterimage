# Snow Globe

- **The idea.** Picking up a snow globe and shaking it, with the snow behaving the way it does in water.
- **In the first three seconds.** A glass globe on a walnut desk lifts itself for a quick shake, and the snow that lay on a little lit-up village whirls up and drifts back down, and a blurred winter street of warm windows and falling snow through the window behind.
- **What the pointer does.** Everyone knows what to do with a snow globe: press lifts it off the desk with its shadow falling away, and how hard you shake decides how wild the snowstorm is; then you watch it settle, which is the part people actually love.
- **Where a headline would sit.** The globe stands right of centre and high on phones, so the lower left is dark, quiet desk under the title.
- **Its nearest neighbour.** First Snow lets you write in snow lying on a bench; Snow Globe is a three.js glass object you pick up and shake, with snow simulated in water and a village seen through refracting glass.
- **What could ruin it.** Too heavy, so it has one shadow map, one transmission pass, flakes as two instanced meshes and the scene drawn at about 2 megapixels. Looking like a toy render, so the glass refracts and reflects a real room, the base is lacquered walnut with brass, and the snow settles on roofs.

## Implementation

Shake the container, not the snow: feeding the change in the globe's velocity into the water gives every gesture the right storm for free.

Each flake reads the eddies at its own offset: settling particles in a steady cellular flow gather into falling columns, which in a globe looks wrong.

- start · a turned walnut base and brass collar, a snowy mound, church, houses with lit windows and ragged firs, a reflection environment of a dark room with the window and the lamp
- cpu · the globe on a spring to your hand while pressed, tilting with its motion; its change in velocity in its own frame feeds a slosh, a decaying swirl and eddies; flakes follow the water, sink, slide on the glass and rest on the mound and roofs
- scale · the glass is 12 cm across and 2 units wide, so a unit is 6 cm; the mug, books, candle, window and curtain are all measured from that, and anything added has to be, or the globe reads as a fishbowl among dollhouse furniture
- layout · the candle, books and mug stand in different places on wide and tall screens (resize), and the desk and glass shaders read those places from shared uniforms, so their reflections follow
- three.js · a lamp with one shadow map, a transmissive glass sphere that refracts the opaque scene, instanced flakes and glitter, a winter street outside the window
- post · depth of field with an in-focus band round the globe, bloom, ACES tone mapping, sRGB and dither
