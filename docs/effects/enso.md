# Ensō

- **The idea.** One ensō painted in front of you, and then the brush is yours.
- **In the first three seconds.** The brush comes down and sweeps one wide circle on warm paper, black and wet at the start, torn into dry streaks at the end.
- **What the pointer does.** You feel the brush: slow down and it pools, flick and it breaks into bristles, and the ink goes on bleeding after you have lifted it.
- **Where a headline would sit.** Bare washi in the lower left. The circle sits to the right; on a phone it sits high.
- **Its nearest neighbour.** Ebru, the other wet craft. There colour floats and stays sharp; here black soaks in and cannot be undone.
- **What could ruin it.** A brush stroke made of thin parallel lines looks digital, so hairs clump and split by noise. The sim is small and the picture pass is one read of it.

## Implementation

Dry brush is about where ink is missing: give every clump of hair its own moment to run out and a flat stroke turns into a gesture.

Exchange between texels is pairwise and stays under the explicit diffusion limit, so ink never appears from nowhere. Permeability is baked into the sheet when it is laid. The stamp is a capsule from the last brush position to this one, cut by noise along the hair direction whose threshold rises as the load runs out.

- pass 1 · ink state: wet pigment, settled pigment, water; diffusion along fibres, the brush stamped once a frame
- pass 2 · washi with fibres and raking light, ink tones and gloss, seal, and the brush with its shadow
