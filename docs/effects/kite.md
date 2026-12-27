# Sea Breeze

- **The idea.** Standing on a windy beach flying a stunt kite, and actually holding the lines.
- **In the first three seconds.** A bright kite loops round a figure of eight over a glittering sea, three long ribbon tails drawing curves across a deep blue sky, with surf, dunes and marram grass below.
- **What the pointer does.** The hand gets the lines, not a cursor: drag sideways and the kite turns that way, loops if you keep pulling, dives when you aim it down, and climbs to a hover when you let go, so there is real skill to it and a reason to come back.
- **Where a headline would sit.** The sea and the flat wet sand along the bottom left stay calm under the title; the dunes and grass are on the right.
- **Its nearest neighbour.** Lantern Night lets you release sky lanterns over a lake at night; Sea Breeze is a bright daytime beach where you fly one kite yourself, with its own flight model and tails that write its path.
- **What could ruin it.** Too heavy, so the sea is one analytic shader with no reflections pass, the shadow map is drawn once, and the scene is drawn at about 2 megapixels. Losing the kite, so the camera follows it and keeps it inside the frame wherever it flies.

## Implementation

A dual-line kite is just a point on a sphere round your hands with a heading: speed comes from where it is in the wind window, and steering only turns the heading.

The rim of the wind window never turns the kite against the hand. Speed out of the window dies away there, a pull brings the kite round quicker while it points outward and lets it run once it points back in, so no corner can hold it, whichever way it is steered. (It used to push the heading at the sides and overhead, and where two rims met the pushes cancelled out and pinned it for good, the idle flyer too.) Check `fly()` from every place and heading against constant steers before changing it. A held turn is let out a little while the kite heads the way the hand points, so its loops travel that way across the sky. The grip follows the hand past full lock, so moving back turns the kite back at once.

The camera picks its own pitch and yaw from the kite, then is pushed just enough to keep the kite inside the middle of the frame, so loops near the edge of the window never leave the picture.

- start · a sail of ripstop panels painted on a canvas, carbon spars, a rippled beach heightfield, 7000 marram blades in clumps, a groyne, cumulus ray marched into a panorama, one static shadow map from the sun
- cpu · flight in the wind window (speed by window position, gravity on climbs and dives, turning by the line difference, edges and ground avoidance); a figure-of-eight autopilot when idle; verlet ribbon tails dragged into the air; bowed lines
- three.js · a sky with sun and the cloud panorama, an analytic sea with swell, sky reflection, sun glitter and surf, sand with ripples, wet band and wrack line, grass that bends in the wind, a sail that glows with the sun behind it
- post · bloom on the sun and glitter, ACES tone mapping, sRGB and dither

The sea is seen almost edge on, so a pixel out by the breakers holds half a metre of water and more. Foam finer than that landed on other pixels every frame and flickered. `patches()` makes the foam's holes grow with distance so they never get much under three pixels tall, and every edge in the foam is widened by the pixel's own size (`blur`). Anything new drawn on the water needs the same, and shows only in consecutive frames, never in a still.

The foam's pattern belongs to its breaker (`foamAt` in the breaker's own coordinates) and slips back from the crest at 0.2 m/s. It used to lie still on the water, so each crest ran over a new pattern several times a second and boiled, which looked like film played too fast. A breaker comes in at about 1.1 m/s, one every 8 seconds, and the wind control never touches the sea. Judge the pace with the camera held still, over several seconds.
