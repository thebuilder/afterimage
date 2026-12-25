# Topple

- **The idea.** The satisfaction of a domino run, at a scale you never get to build yourself, with a picture hidden in it.
- **In the first three seconds.** A huge spiral of ivory dominoes on dark polished concrete with long raking shadows, and the first board already tipping at the centre, so a wave starts running round and colour blooms behind it.
- **What the pointer does.** Knocking a domino is the most obvious thing in the world to do, and the result is out of all proportion: one tap anywhere starts a wave that runs for half a minute and paints the floor. Boards rock as your hand passes over them, and dragging stands fallen ones back up so you can set up your own run.
- **Where a headline would sit.** The spiral sits right of centre and the camera looks across it, so the lower left is bare concrete in soft focus under the title.
- **Its nearest neighbour.** Quarter Turn has domino-like waves of turning tiles on a flat poster, and Cradle is a ray-traced desk toy. Topple is a three.js chain of 1600 real boards with leaning physics and a picture that only appears as they fall.
- **What could ruin it.** Too heavy, so the boards are one instanced rounded box, the physics is one pass of angle limits along the chain, and the scene is drawn at about 2 megapixels. A one-off gimmick, so the run resets itself from the far end and the tap and drag let you start waves anywhere.

## Implementation

A domino run needs no collision detection: in a chain, the only contact is each board's top on the next board's back, so it is one angle limit per board.

The limit for board i is the next board's angle plus asin(gap times cos(next) over height). Clamping from the far end backwards lets one pass carry a push down the whole stack, so a board you stand up lifts the one leaning on it to exactly the right angle.

- start · a 1600 board Archimedean spiral, each board's back colour from a pinwheel at its position; a studio of softbox cards prefiltered for reflections
- cpu · per board: swing under gravity, then from the far end back clamp each angle to where it rests on the next, hand on the swing at a knock; righting under the hand; the idle run and reset
- three.js · one instanced rounded box with clearcoat lacquer and the painted back revealed as it lies down, a polished concrete floor with saw cuts that mirrors every board, a 2048 shadow map from a low key light, into a half-float MSAA target
- post · depth of field gathered from the depth buffer, a small bloom, ACES tone mapping, sRGB and dither
