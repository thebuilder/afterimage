# Iridescent Silk

- **The idea.** A sheet of shot silk lying in long folds, the kind that changes colour as it turns.
- **In the first three seconds.** Soft and expensive: deep folds slide past with a bright band down each one, peacock blue going to violet, magenta and red where the cloth turns.
- **What the pointer does.** You handle it. The folds lean after your hand, and holding catches the sheet and winds every fold that runs past round your finger, until you let go.
- **Where a headline would sit.** The lower left, where the folds are broad and the shine is held back.
- **Its nearest neighbour.** Dye House, the other silk. Those are whole panels hanging in a hall; this is the cloth itself, an arm's length away.
- **What could ruin it.** Oil-slick colour is a common trend and turns to sludge if every hue shows at once, so the dyes sit on one ramp and only the lean of the cloth moves along it. The weave fades out before it can shimmer.

## Implementation

The colour is not where the cloth is but which way it leans.

The height is a stack of rounded pleats with sharp valleys, all running one way and led astray by slow bends, so folds gather and split like a sheet pulled from a corner. Light is worked out from the direction of the threads, not only from the surface normal, which stretches the highlight into the band that satin has. The dyes sit on a ramp from peacock blue through violet and magenta to copper, and the lean of the cloth against the threads picks the place on it, with the sheen drawn from a little further along. The weave is laid out in the sheet, so it bunches where the cloth climbs. A few steps toward the light find the shade of the next fold.

- single pass · folded height field, twill weave, anisotropic satin light, shot-silk dye ramp, fold shadows
