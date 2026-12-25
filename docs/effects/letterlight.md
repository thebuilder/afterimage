# Letterlight

- **The idea.** A classical head typeset entirely in letters, lit by a lamp you hold, so the light itself is written.
- **In the first three seconds.** A marble face looks slowly aside in a dark room, and only then do you see that the brow, the lips and the locks of hair are all made of type.
- **What the pointer does.** The pointer is the lamp. Moving it rewrites the whole face, hollows the eyes, swings the typed shadow across the wall. A press sends a ripple of scrambled letters out from your hand.
- **Where a headline would sit.** The dark left half and lower left, where the wall stays unlit until the lamp is carried there. On a phone the bust rises and leaves the lower third empty.
- **Its nearest neighbour.** Glyph Tide, the other picture made of characters. There the type is the surface and moves like water; here every letter is chosen for its ink to describe light on a solid form.
- **What could ruin it.** ASCII art can read as a terminal novelty, so the type is soft inked letterforms in warm and cold light, not green phosphor, and the subject is a face, which the eye reads from very little. Too much churn would read as noise, so cells only change near the edge of a brightness step.

## Implementation

Letters make a usable grey scale once they are sorted by how much ink they lay down, and a face survives that scale better than any other subject.

Every fragment snaps to the centre of its letter cell before anything is computed, so all pixels in a cell agree on one ray, one brightness and one letter. The head is a signed distance field mirrored left to right: skull, jaw, brow, lids, a straight nose, lips, ears, and a cap of locks bound by a band, on a neck that turns it against the shoulders. Rays march only between the entry and exit of a bounding sphere. A warm lamp carries the form, a cold light from behind draws the far cheek, and hollows see less of the room. The lit value picks one of fourteen glyphs sorted by pixel count on a ramp of even steps, with a per-cell offset that re-rolls now and then. Where the normal turns edge-on the cell takes a stroke from the angle of the outline instead. The font is 5x7 bits packed into two u32s per glyph and read bilinearly, then thresholded, which rounds the pixel letters into soft inked forms.

- single pass · per-cell sphere trace of a modelled head, warm key from a moving lamp, cold rim from behind, ambient occlusion and soft shadows, glyph lookup from a packed 5x7 font
