# Overprint

- **The idea.** A risograph poster of a sunset, printed in three fluorescent inks that slip out of register under your hand.
- **In the first three seconds.** Warm and tactile: a light paper ground and bright dots, the opposite of the dark glowing heroes around it, with hills across the water, a boat with a tanned sail and ripples moving on the sea.
- **What the pointer does.** The plates part as the pointer moves, showing how the colours are built, and a loupe magnifies the dots so the print becomes the picture. A press jolts the drums and they shudder back into place.
- **Where a headline would sit.** The bare paper in the sky and margins. Dark type reads on it like ink on a real poster.
- **Its nearest neighbour.** Lowlight Harbor, which also imitates an old medium and also sets a sun over water. That one is a dark screen in sixteen colours; this is ink on paper, and the only light-ground effect so far.
- **What could ruin it.** The loupe could feel like a demo trick, and a large Register makes it look broken rather than printed. Dense dots can shimmer when scaled down on a phone.

## Implementation

Real misregistration is the whole plate moving, so each ink samples both the artwork and its dot grid through the same offset.

Each plate uses a cosine spot function, 0.5 + 0.25(cos 2πx + cos 2πy), thresholded against the tone. It gives round dots in the highlights, a checkerboard at 50% and round holes near solid, and because it is continuous across cells there are no seams even though the tone is read per pixel. The screens sit at 75°, 15° and 45°, so overlapping inks form rosettes instead of a beat pattern. Coverage is anti-aliased with fwidth of the spot value, roughened with high-frequency noise gated by tone so blank paper stays clean, and modulated by low-frequency starvation and fine grain. Inks are transmittances multiplied over the paper in press order. The loupe remaps the print coordinate toward the pointer before anything is sampled, so it magnifies dots, grain and misregistration together.

- single pass · procedural art separated into three tones, three rotated cosine halftone screens, subtractive overprint, a turned ring and glass over the magnified print
