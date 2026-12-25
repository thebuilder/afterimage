# Murmuration

- **The idea.** A starling murmuration at dusk over a flooded marsh, with you as the falcon.
- **In the first three seconds.** Still water, rose sky, reeds, and a great living cloud of birds pouring itself from one shape into the next.
- **What the pointer does.** It is a hunt. The flock splits round the falcon, a wave of alarm runs away from it through the birds, and they close up again behind you.
- **Where a headline would sit.** The dark bank and still water along the bottom, and the empty sky the flock leaves on the left.
- **Its nearest neighbour.** Shoal, the other crowd. Those are fish in blue water, near enough to count; these are far off against the light, and you see the shape before the birds.
- **What could ruin it.** Small dark marks can read as noise, so the birds have wings that beat and the flock has depth. Each simulated bird checks every other, so only 1,200 think and the rest keep them company.

## Implementation

Only 1,200 birds think. Each leads fifteen more that exist only while they are drawn.

Reynolds flocking in a compute pass: cohesion toward the local middle, alignment with the local heading, separation up close, plus a slow swirling wind that folds the crowd and a roost that wanders over the marsh. Every bird tests every other, which is the wrong algorithm above a few thousand but beats a spatial hash here. Alarm works like a nerve: a bird fires when a neighbour fired a moment ago, then rests, so a fright travels as a front rather than all at once, and frightened birds roll. The draw stage bends the whole crowd like a sheet in slow wind, gives each simulated bird fifteen companions on slow orbits, builds body and wings from the vertex number alone, beats and folds them, and turns them with the bank angle. The marsh mirrors the same bird buffer, stretched by the ripples.

- compute · O(n²) flocking in three dimensions with contagious alarm, ping-pong storage
- pass 1 · 19,200 instanced birds of six triangles, multisampled
- pass 2 · sky, cloud, woods in mist, falcon, water that mirrors the flock, reeds
