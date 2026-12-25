# Rack Focus

- **The idea.** A cinema focus pull down a rainy avenue, and you are the focus puller.
- **In the first three seconds.** Big soft discs of string light hang over a whole city of colour, then the lens racks and the street snaps into detail.
- **What the pointer does.** Point at a taxi, a far tower or the bulbs in front of you and the lens goes there, with the small breath and settle of a real one.
- **Where a headline would sit.** The dark balcony ledge along the bottom.
- **Its nearest neighbour.** Snow Globe also blurs its background, as a setting. Here the blur is the subject.
- **What could ruin it.** Blur is expensive if done by brute force, so lights are gathered along their rows, the still street is kept until the focus moves, and it is drawn smaller while the lens is racking.

## Implementation

Along a straight row of lamps, screen position is linear in one over distance, and so is blur, which turns finding the lights that reach a pixel into a short range check.

The lens follows a critically damped spring in diopters toward the depth under the pointer. Facades are walked per frontage, windows are box filtered by the blur so they never alias, and reflections trace the same fronts from minus the camera height with jittered samples. While the lens racks the still pass runs at 62 percent size; the sharp one lands with the focus.

- pass 1 · still street: dusk sky, facades, shops, wet road, lamps, each spread by its circle of confusion; redrawn only while focus moves
- pass 2 · traffic, signals, string lights and beams through the same lens, film shoulder, vignette
