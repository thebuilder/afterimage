# Cat's Eye

- **The idea.** A tray of glass marbles in window sun that you tilt with your hand, so they pour, roll and click.
- **In the first three seconds.** Sixty bright marbles slosh slowly across a honey maple tray as an unseen hand rocks it, window bars lying across the wood and small coloured spots of focused sun sliding under the glass.
- **What the pointer does.** Your hand is the low side of the tray: move it and the whole heap pours after it, which is what anyone does with a tray of marbles; a tap raps the wood and makes them jump.
- **Where a headline would sit.** The dark oak table in the lower left, outside the tray and away from the window patch.
- **Its nearest neighbour.** Cradle knocks five steel balls on a desk and Topple sets off a chain of dominoes; Cat's Eye is a heap of many small glass objects moved together by tilting their whole world, with the light they throw.
- **What could ruin it.** Too heavy, so one transmission pass serves all the glass, the marbles are four instanced meshes, the window is shadow-only geometry and the scene draws at about 2 megapixels. A clumped heap that sits still, so idle rocking keeps them moving and the rolling resistance lets them spread.

## Implementation

Rolling marbles on a tilted tray are just 2D balls feeling 5/7 of gravity along the slope; the rest of the realism is light: glass that refracts, sun focused under it, and a window whose bars fall across everything.

A glass ball is a lens with its focus about half a radius beyond its far side, so the bright spot lands where a ray from its centre, away from the sun, meets the floor: inside its shadow, stretched along the light.

- start · a room of cards for the reflections (window panes, ceiling, a cool side light), a swirl atlas of eight designs on a canvas, twisted four-petal vanes for the cat's eyes, a maple tray of rounded boxes, an oak table, and window bars that only the shadow map sees
- cpu · tilt on a spring toward the pointer or idle rocking; gravity in the tray's frame; four substeps of rolling with resistance, wall bounces, ball-on-ball impulses and hops after a rap; rolling turns each ball; the hardest knocks each frame become clicks
- three.js · transmission glass over coloured vanes, clearcoat swirls, polished steel, procedural oiled wood in boards, sun shadows through the window, tinted caustic spots and contact pools on the tray floor
- post · bloom on glints and caustics, ACES tone mapping, vignette, sRGB and dither
