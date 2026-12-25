# Vigil

- **The idea.** Rows of votive candles in a dark chapel that you can blow out with a sweep of the hand and light again by holding still.
- **In the first three seconds.** Red and amber glass glowing in tiers out of the dark, dozens of small flames each swaying a little differently, with soft discs of other candles far down the aisle.
- **What the pointer does.** Moving the pointer moves the air. A slow pass makes the flames bow one after another; a quick one snuffs a whole path and leaves threads of smoke with an ember under each. Hold still and they take light from your hand.
- **Where a headline would sit.** The lower left, where the nearest glasses have not been lit yet and stand dark against the shelf. On a phone, the dark wall above.
- **Its nearest neighbour.** Lantern Night, the other crowd of small flames. Lanterns drift away over open water and are let go; these stand still in a room, and what you change is which of them burn.
- **What could ruin it.** Fire can look cheap, so the flames sit inside thick coloured glass with wax and soot around them. A repeated cup reads as clip art, so size, colour, wax level and flame height vary and only some are lit. Blowing them all out would leave a black page, so neighbours always relight.

## Implementation

A scene lit only by its flames needs no lights at all: one brightness and one lean per candle, sent up as a small array, drive every glow, streak and reflection in the picture.

The stand is five rows of fifteen candles. The CPU keeps lean, brightness, flicker and smoke for each and sends them as two uniform arrays. The pointer's velocity becomes air at each flame, falling off with distance; it drives the lean on an underdamped spring, raises the flicker, and above a threshold puts the flame out and starts its smoke. Holding near a cold wick lights it, and a dark candle with burning neighbours is relit after a while. In the shader each pixel visits the tiers from back to front. A tier is a brass shelf with a rolled lip and a pierced frieze, then the glasses that stand on it, first upside down in the polish and then upright. A glass is composed in layers: inside wall, wax block with light sinking down it, melt pool, wick, flame seen through flutes, soot, streaks from the flames either side, a crescent of light in the thick foot and the elliptical mouth. Each tier has its own blur, so the third is sharp and the nearest is soft.

- cpu · 75 candles, each with a damped spring for its lean, brightness, flicker and smoke; pointer velocity as air, sweeping out, holding lights, neighbours relight; idle draughts
- fragment · five tiers back to front, each with a shelf, riser and mirrored glasses; layered glass, wax, wick and flame; chapel wall, window and bokeh behind; embers, smoke and warm haze; filmic tonemap
