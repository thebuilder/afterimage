# Calibre

- **The idea.** The back of a fine mechanical watch at arm's length, running, with your hand as the watchmaker's lamp.
- **In the first three seconds.** Precise and warm: brushed steel over a gilt plate, blue screws, a gold balance beating at the right, and a highlight drifting across it all.
- **What the pointer does.** The lamp shows what the finishing is for. Sweep it and bands of light run through the stripes; drag and the ratchet wheel turns and the balance swings wider.
- **Where a headline would sit.** The dark outside the case in the lower left; on a phone, the dark below it.
- **Its nearest neighbour.** Side A, the other machine you light yourself. That is one big disc; this is a hundred small parts, each finished differently.
- **What could ruin it.** Metal looks fake without contrast, so the room is dark with one window in it. Fine grain could shimmer, so it fades out below a pixel.

## Implementation

Metal is recognised by the direction of its scratches: change only that and the same grey becomes satin, sunburst or mother of pearl.

Gear teeth come from folding the angle into one sector. Every layer has a height, and its shadow on the one below is its own distance field read a little way toward the lamp. The brushed highlight is a power of the sine between the grain and the half vector; bevels mirror a dark room with one paned window. The balance is smeared over the angle it covers in one frame.

- cpu · balance, lever, escape wheel and train timing, winding from drags, lamp on a spring
- single pass · parts as distance fields stacked by height, per-layer shadows from the lamp, anisotropic highlights, polished bevels, gold case ring
