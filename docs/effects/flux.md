# Flux Field

- **The idea.** A current made visible in embroidery silk: thousands of dyed threads that all lie the way the water runs.
- **In the first three seconds.** Rich and slow. Rivers of crimson, saffron, bone and teal curl round each other, and thin lights run down single threads.
- **What the pointer does.** You comb it. A stroke lays the threads the way your hand moved, they stay combed for a moment and then drift back, and a held press winds them round your finger.
- **Where a headline would sit.** The lower left, where the current runs long and even and the dye is darkest.
- **Its nearest neighbour.** Iridescent Silk, the other cloth. That is one folded sheet of satin; this is seven thousand separate threads, and what you see is the current that arranges them.
- **What could ruin it.** Pattern from edge to edge can shout. The dye runs in broad rivers rather than confetti, and the pile throws real shade, so the eye finds large shapes first.

## Implementation

No thread is stored. All seven thousand are traced again through the current every frame.

A compute pass walks each thread forward from a fixed starting point, 48 steps through the curl of a slowly changing noise. Curl has no sources or sinks, so the threads fold and turn without piling up. Every step looks half a step ahead first: with plain steps the threads creep outward and every eddy opens into a hole. The last sixteen strokes of the hand are added to the current as directions that fade over a second or two, and a held press adds a whirlpool. The draw reads the points straight out of storage as one strip per thread, bends the normal across the ribbon so it looks round, and lights it with a band that depends on the thread's direction, which is what makes silk look like silk. Height goes into the alpha channel, and the last pass uses it to let high threads shade low ones.

- compute · midpoint streamlines, 7,000 threads of 48 points through curl noise plus the hand's strokes
- pass 1 · instanced ribbon strips shaded as round cord, depth tested, 4x multisampled, height kept in alpha
- pass 2 · shadow and closeness from that height, halo, filmic tonemap
