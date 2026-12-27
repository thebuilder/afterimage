# Singing Ice

- **The idea.** A frozen lake as clear as glass, and it cracks and sings where you press it.
- **In the first three seconds.** You stand on turquoise ice with old fractures hanging in it like curtains, a ridge of upended slabs glowing with the sun behind them. Then a crack runs in from far off and stops at your feet.
- **What the pointer does.** Everyone has wanted to break good ice. Press and it stars under your finger, a fracture shoots across the lake and chips fly; drag and the crack follows you. What you break stays broken.
- **Where a headline would sit.** The dark clear ice in the lower left.
- **Its nearest neighbour.** Kintsugi mends a break and First Snow keeps your trench. Here you make the break, and it goes down into the ice as well as along it.
- **What could ruin it.** Cracks that look like white lines drawn on a floor, so each one is a sheet that reaches down and mirrors the sky; ice that looks like blue plastic, so its colour comes from its depth; and a bare floor, so there is snow, trapped gas and a real ridge.

## Implementation

- cracks (cracks.ts) · each is a row of up to 64 nodes in a float texture, found once when it starts and then uncovered as its front runs along it. It stops where it meets an older one. Past 146 the oldest freeze shut.
- under the surface (under.ts) · the lake is flat, so for any point below it the place on the surface where its light comes out can be solved for. Each corner of the crack sheets and gas bubbles is drawn there, so they bend as in real ice at the price of ordinary triangles.
- lake (lake.ts) · colour from depth, layers of bubble cloud, scratches, frost, a mirror drawn from below (`uFlip`), snow drifts and blown powder.
- ridge (slabs.ts) · plates made from lists of planes, a ray followed through each from face to face. What they let through is multiplied into one flat map that lights the lake in front of them.
- sound (voices.ts, sound.ts) · a crack is a run of tiny clicks of noise with short dead notes in them, a rumble, and very quietly the song: in a plate of ice high notes travel faster than low ones, so what arrives late is falling. As one clean falling note with echoes it sounded like a toy laser.

The layout of old cracks comes from one seed. Any change to how many random numbers a crack uses changes the whole lake: compare a few seeds again.
