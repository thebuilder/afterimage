# Koi

- **The idea.** A garden pond seen from above in a pool of sun, where the koi come to a still hand, flee a quick one and race for food.
- **In the first three seconds.** Sun through the trees lights one part of the pond: a net of light slides over river stones, eight koi of eight breeds glide through it with their shadows under them, lily pads and a pink flower lie in the corner. A few seconds in a pinch of food lands, rings spread and the fish turn to it.
- **What the pointer does.** The fish read your hand the way real koi read a person at the edge: hold still and the nearest come and stand round it nose in, move fast and they bolt, press and food lands where you pressed and they race for it. Every move leaves ripples that bend the picture and the light on the bottom.
- **Where a headline would sit.** The lower left: the trees shade it, and the fish steer away from it on wide screens.
- **Its nearest neighbour.** Lido, also water seen from above with ripples and caustics. Lido is an empty pool about light; here the water is a stage for living fish that respond to you.
- **What could ruin it.** Fish that look like stickers, so they have round bodies that take light and shadow, scales, eyes, barbels and fins with rays, and they keep off each other's backs. A bed that looks like wallpaper, so the stones are real shapes with their own shadows. Ripples that turn the reflected garden into marbling, so the reflection is kept broad and faint.

## Implementation

Redone in three.js on 2026-12-27; the first version was one flat WGSL picture.

Everything is in metres with the water's surface at y = 0. The camera never moves, so the stones are drawn once into two pictures (how they answer the sky, how they answer the sun) and each frame only lights those. Whatever the sun touches is looked up by where its ray came in through the surface: the shade of the trees, the shadows of fish and leaves and the net of light are all one flat map, and fall on fish and stones alike without any shadow camera.

- The ripples are a damped wave on a grid, stepped at 60 a second whatever the screen does.
- The net of light is a sheet of 340 by 250 squares pushed to where the surface bends the sun; each square is as bright as it has shrunk, and they add up.
- The pond is drawn dry first, with depth in alpha, and the water quad then bends that picture by slope times depth, a little more for blue than for red.
- A koi is a head that steers and 13 joints that follow, with a swimming wave on top. Coats are painted once into a texture each: kohaku, sanke, showa, yamabuki, platinum, chagoi, tancho, asagi.
- Two fish swimming one on top of the other read as one spliced fish from above, however deep the lower one is. `shove()` counts joints that lie over each other and turns the two apart.
- Fine leaves in the reflected garden fold up into contour lines through the ripples. Keep `above()` soft.
